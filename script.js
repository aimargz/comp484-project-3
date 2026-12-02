"use strict";

// Keep the starter selectors; defer in index.html makes the DOM available first.
const testWrapper = document.querySelector(".test-wrapper");
const testArea = document.querySelector("#test-area");
const originParagraph = document.querySelector("#origin-text p");
const resetButton = document.querySelector("#reset");
const theTimer = document.querySelector(".timer");
const wpmDisplay = document.querySelector("#wpm");
const errorsDisplay = document.querySelector("#errors");
const statusMessage = document.querySelector("#status");
const stateLabel = document.querySelector("#state-label");
const progressBar = document.querySelector("#progress");
const progressLabel = document.querySelector("#progress-label");
const progressPercent = document.querySelector("#progress-percent");
const highScoreList = document.querySelector("#high-scores");
const emptyScores = document.querySelector("#empty-scores");
const storageNote = document.querySelector("#storage-note");
const motionSelect = document.querySelector("#typing-motion");
const passagePanel = document.querySelector("#origin-text");
const deskLamp = document.querySelector("#desk-lamp");

// Eight original passages; ordinary sentences include case, spaces and punctuation.
const paragraphs = [
    "The computer lab opens at eight. Two monitors are on, a printer needs paper, and someone has left a blue water bottle next to the keyboard by the door.",
    "The server fits on a shelf under the desk. It runs a file share and a small website, but the cooling fan gets loud whenever the nightly backup starts.",
    "The bus was ten minutes late this morning. By the time it reached campus, the coffee in my travel mug was cold and the parking lot was already full.",
    "The laptop works with a different cable. I label the broken one, check the network connection, and restart the download before moving to the next desk.",
    "There are three tabs open: the assignment, the browser console, and the page I am building. A missing bracket has kept the reset button from working.",
    "We ordered tacos from the truck near campus after class. Everyone wanted a different salsa, so we ended up carrying six small cups back to the table.",
    "The new keyboard has quieter switches than the old one. The space bar still rattles a little, but at least the microphone no longer picks up every key.",
    "I saved the photos in a folder named December, then copied it to the backup drive. The transfer took long enough for me to make dinner and wash the dishes."
];

const scoreStorageKey = "comp484.typingDesk.topThree.v1";
const motionStorageKey = "comp484.typingDesk.motion";
const motionModes = ["both", "lamp", "keys", "off"];
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const stateColors = { ready: "#878d88", typing: "#2463b4", error: "#bf4136", complete: "#23734e" };
const stateNames = { ready: "Ready", typing: "On track", error: "Check your text", complete: "Passage complete" };

// All values belonging to one attempt live together. Saved scores are separate.
const session = {
    timerId: null,
    startedAt: null,
    elapsedMs: 0,
    errors: 0,
    previousText: "",
    finished: false
};
let originText = "";
let passageCharacters = [];
let lampIndex = 0;
let previousParagraphIndex = -1;
let beforeEdit = null;
let composing = false;
let storageAvailable = true;
let highScores = loadHighScores();

// A leading zero is for display only; timing and sorting always use numbers.
function addLeadingZero(number) {
    return number < 10 ? "0" + number : String(number);
}

function formatTime(milliseconds) {
    const hundredths = Math.floor(milliseconds / 10);
    const minutes = Math.floor(hundredths / 6000);
    const seconds = Math.floor(hundredths / 100) % 60;
    return addLeadingZero(minutes) + ":" + addLeadingZero(seconds) + ":" + addLeadingZero(hundredths % 100);
}

function calculateWpm(characterCount, elapsedMs) {
    if (elapsedMs <= 0) return 0;
    // One standard word is five characters, including spaces and punctuation.
    return Math.round((characterCount / 5) / ((elapsedMs / 1000) / 60));
}

function runTimer() {
    // The interval refreshes the display; elapsed real time supplies the clock.
    // A delayed/background-tab callback cannot make the timer lose seconds.
    session.elapsedMs = performance.now() - session.startedAt;
    theTimer.textContent = formatTime(session.elapsedMs);
    // Wait one second before showing pace to avoid a meaningless opening spike.
    wpmDisplay.textContent = session.elapsedMs >= 1000 ? calculateWpm(testArea.value.length, session.elapsedMs) : "0";
}

function startTimer() {
    // Only one interval may exist, even after repeated input events or clicks.
    if (session.startedAt !== null || session.finished) return;
    session.startedAt = performance.now();
    session.timerId = window.setInterval(runTimer, 10);
}

function setVisualState(state, message) {
    testWrapper.dataset.state = state;
    testWrapper.style.borderColor = stateColors[state];
    testArea.setAttribute("aria-invalid", String(state === "error"));
    stateLabel.textContent = stateNames[state];
    // Announce state changes, not every timer tick or correct character.
    if (statusMessage.textContent !== message) statusMessage.textContent = message;
}

function renderPassage(typedText, newMatchIndex = -1) {
    let matchedPrefix = 0;
    while (matchedPrefix < typedText.length && typedText[matchedPrefix] === originText[matchedPrefix]) {
        matchedPrefix += 1;
    }

    // Keep the same character nodes between keystrokes so their hops can overlap.
    passageCharacters.forEach((character, index) => {
        character.className = "";
        if (index < typedText.length) {
            character.className = typedText[index] === originText[index] ? "matched" : "incorrect";
        } else if (index === typedText.length) {
            character.className = "current";
        }
    });

    const percent = Math.floor((matchedPrefix / originText.length) * 100);
    progressBar.value = percent;
    progressBar.textContent = percent + "%";
    progressLabel.textContent = matchedPrefix + " / " + originText.length + " characters matched";
    progressPercent.textContent = percent + "%";

    const correctKey = newMatchIndex >= 0 && newMatchIndex < matchedPrefix;
    lampIndex = Math.min(matchedPrefix, passageCharacters.length - 1);
    positionLamp(correctKey);
    if (correctKey && !reducedMotion.matches && (motionSelect.value === "both" || motionSelect.value === "keys")) {
        const letter = passageCharacters[newMatchIndex];
        for (const animation of letter.getAnimations()) animation.cancel();
        // Relative positioning moves the printed character without changing wrapping.
        // Keep the match color throughout the hop; red in the passage means typo.
        letter.animate([
            { top: "0" },
            { top: "-9px", offset: 0.42 },
            { top: "0" }
        ], { duration: 230, easing: "ease-out" });
    }
}

function positionLamp(hop = false) {
    if (motionSelect.value !== "both" && motionSelect.value !== "lamp") return;
    const character = passageCharacters[lampIndex];
    if (!character) return;

    // The next character's coordinates keep the lamp with the text as it wraps.
    const left = Math.max(2, character.offsetLeft + character.offsetWidth / 2 - 13);
    const top = character.offsetTop - 24;
    const previousLeft = Number.parseFloat(deskLamp.style.left);
    const previousTop = Number.parseFloat(deskLamp.style.top);
    for (const animation of deskLamp.getAnimations()) animation.cancel();
    deskLamp.style.left = left + "px";
    deskLamp.style.top = top + "px";

    if (!hop || reducedMotion.matches) return;
    // On a line wrap, hop at the new position instead of crossing the whole panel.
    const distance = previousTop === top ? previousLeft - left : 0;
    deskLamp.animate([
        { transform: "translateX(" + distance + "px)" },
        { transform: "translate(-3px, -9px) rotate(7deg)", offset: 0.45 },
        { transform: "translate(0, 0)" }
    ], { duration: 205, easing: "ease-out" });
}

function stopTypingMotion() {
    for (const element of [deskLamp, ...passageCharacters]) {
        for (const animation of element.getAnimations()) animation.cancel();
    }
}

function setMotionMode(mode) {
    motionSelect.value = motionModes.includes(mode) ? mode : "both";
    passagePanel.dataset.mode = motionSelect.value;
    stopTypingMotion();
    positionLamp();
}

function loadMotionMode() {
    try {
        return localStorage.getItem(motionStorageKey);
    } catch {
        return null;
    }
}

function countNewErrors(event, typedText) {
    const previousText = session.previousText;
    // Backspace, Delete and cutting text correct the attempt; they add no errors.
    if (event.inputType && event.inputType.startsWith("delete")) return -1;

    let insertionStart = 0;
    let insertionEnd = typedText.length;
    if (beforeEdit && beforeEdit.text === previousText && event.inputType && event.inputType.startsWith("insert")) {
        // beforeinput preserves the caret/selection for mid-sentence edits.
        insertionStart = beforeEdit.start;
        const retainedLength = previousText.length - (beforeEdit.end - beforeEdit.start);
        insertionEnd = insertionStart + Math.max(0, typedText.length - retainedLength);
    } else {
        // Fallback: find the changed range when beforeinput is unavailable.
        while (insertionStart < previousText.length && insertionStart < typedText.length && previousText[insertionStart] === typedText[insertionStart]) {
            insertionStart += 1;
        }
        let previousEnd = previousText.length;
        while (previousEnd > insertionStart && insertionEnd > insertionStart && previousText[previousEnd - 1] === typedText[insertionEnd - 1]) {
            previousEnd -= 1;
            insertionEnd -= 1;
        }
    }
    // Count only new typos and return the last correct insertion for the effect.
    let newMatchIndex = -1;
    for (let index = insertionStart; index < insertionEnd; index += 1) {
        if (typedText[index] !== originText[index]) {
            session.errors += 1;
        } else {
            newMatchIndex = index;
        }
    }
    return newMatchIndex;
}

function checkText(event) {
    if (session.finished) return;
    const typedText = testArea.value;
    if (typedText.length > 0) startTimer();
    // Wait for a composed character to be committed before checking it.
    if (event.isComposing) return;
    const newMatchIndex = countNewErrors(event, typedText);
    beforeEdit = null;
    session.previousText = typedText;
    errorsDisplay.textContent = session.errors;
    if (session.startedAt !== null) runTimer();

    // Length alone is insufficient: case, punctuation AND spaces must match.
    // Do not trim(), because the assignment requires an exact match.
    if (typedText === originText) {
        finishTest();
    } else if (session.startedAt === null) {
        setVisualState("ready", "Start typing to begin.");
    } else if (typedText === originText.substring(0, typedText.length)) {
        setVisualState("typing", "Your text matches so far.");
    } else {
        setVisualState("error", "There is a typo. Match the passage to get back on track.");
    }
    renderPassage(typedText, newMatchIndex);
}

function finishTest() {
    window.clearInterval(session.timerId);
    session.timerId = null;
    session.finished = true;
    testArea.readOnly = true;
    const wpm = calculateWpm(originText.length, session.elapsedMs);
    wpmDisplay.textContent = wpm;
    saveScore({ elapsedMs: session.elapsedMs, wpm: wpm, errors: session.errors });
    const rank = highScores.findIndex(score => score.elapsedMs === session.elapsedMs);
    const bestMessage = rank === 0 ? " A new personal best!" : "";
    setVisualState("complete", "Finished in " + formatTime(session.elapsedMs) + " at " + wpm + " WPM with " + session.errors + " mistake" + (session.errors === 1 ? "" : "s") + "." + bestMessage);
}

function chooseParagraph() {
    // Sample all indices except the last one, so Start Over always changes text.
    let nextIndex;
    if (previousParagraphIndex === -1) {
        nextIndex = Math.floor(Math.random() * paragraphs.length);
    } else {
        nextIndex = Math.floor(Math.random() * (paragraphs.length - 1));
        if (nextIndex >= previousParagraphIndex) nextIndex += 1;
    }
    previousParagraphIndex = nextIndex;
    originText = paragraphs[nextIndex];
    const fragment = document.createDocumentFragment();
    passageCharacters = Array.from(originText, value => {
        const character = document.createElement("span");
        character.textContent = value;
        fragment.appendChild(character);
        return character;
    });
    originParagraph.replaceChildren(fragment);
}

function resetTest(shouldFocus = true) {
    window.clearInterval(session.timerId);
    session.timerId = null;
    session.startedAt = null;
    session.elapsedMs = 0;
    session.errors = 0;
    session.previousText = "";
    session.finished = false;
    beforeEdit = null;
    composing = false;
    testArea.value = "";
    testArea.readOnly = false;
    theTimer.textContent = "00:00:00";
    wpmDisplay.textContent = "0";
    errorsDisplay.textContent = "0";
    stopTypingMotion();
    chooseParagraph();
    renderPassage("");
    setVisualState("ready", "Start typing to begin.");
    // Reset the current attempt, while keeping the three saved personal bests.
    if (shouldFocus) testArea.focus();
}

function loadHighScores() {
    try {
        const storedScores = JSON.parse(localStorage.getItem(scoreStorageKey) || "[]");
        if (!Array.isArray(storedScores)) return [];
        // Ignore malformed entries rather than allowing a bad save to break typing.
        return storedScores.filter(score => score && Number.isFinite(score.elapsedMs) && score.elapsedMs > 0 && Number.isInteger(score.wpm) && score.wpm >= 0 && Number.isInteger(score.errors) && score.errors >= 0)
            .sort((first, second) => first.elapsedMs - second.elapsedMs).slice(0, 3);
    } catch (error) {
        // Invalid JSON may be replaced on the next save. A blocked browser store
        // also lands here; saveScore checks whether writing is still possible.
        if (!(error instanceof SyntaxError)) storageAvailable = false;
        return [];
    }
}

function renderHighScores() {
    highScoreList.replaceChildren();
    emptyScores.hidden = highScores.length > 0;
    highScores.forEach(score => {
        const item = document.createElement("li");
        const details = document.createElement("div");
        const time = document.createElement("time");
        const stats = document.createElement("span");
        item.className = "score-item";
        time.dateTime = "PT" + (score.elapsedMs / 1000).toFixed(3) + "S";
        time.textContent = formatTime(score.elapsedMs);
        time.setAttribute("aria-label", (score.elapsedMs / 1000).toFixed(2) + " seconds");
        stats.className = "score-detail";
        stats.textContent = score.wpm + " WPM · " + score.errors + " mistake" + (score.errors === 1 ? "" : "s");
        details.append(time, stats);
        item.appendChild(details);
        highScoreList.appendChild(item);
    });
    storageNote.textContent = storageAvailable ? "Scores are saved in this browser." : "Browser storage is unavailable. Scores will last for this visit only.";
}

function saveScore(score) {
    highScores.push(score);
    // Numeric ascending order: a 9-second result must rank before a 10-second one.
    highScores.sort((first, second) => first.elapsedMs - second.elapsedMs);
    highScores = highScores.slice(0, 3);
    try {
        localStorage.setItem(scoreStorageKey, JSON.stringify(highScores));
        storageAvailable = true;
    } catch (error) {
        storageAvailable = false;
    }
    renderHighScores();
}

// input catches actual edits on physical keyboards, mobile keyboards and speech
// input. Unlike keyup, modifier/arrow keys cannot start the clock or add errors.
testArea.addEventListener("beforeinput", () => {
    if (composing) return;
    beforeEdit = { text: testArea.value, start: testArea.selectionStart, end: testArea.selectionEnd };
});
testArea.addEventListener("input", checkText);
testArea.addEventListener("compositionstart", () => {
    composing = true;
    beforeEdit = { text: testArea.value, start: testArea.selectionStart, end: testArea.selectionEnd };
});
testArea.addEventListener("compositionend", () => {
    composing = false;
    checkText({ inputType: "insertCompositionText" });
});
resetButton.addEventListener("click", () => resetTest());
motionSelect.addEventListener("change", () => {
    setMotionMode(motionSelect.value);
    try {
        localStorage.setItem(motionStorageKey, motionSelect.value);
    } catch {
        // The setting still works until the page closes.
    }
});
reducedMotion.addEventListener("change", stopTypingMotion);
window.addEventListener("resize", () => positionLamp());

// Prevent both menu/keyboard paste and dragged text from finishing a test.
function preventTextTransfer(event) {
    event.preventDefault();
    if (!session.finished) statusMessage.textContent = "Type the passage yourself; pasted and dropped text is disabled.";
}
testArea.addEventListener("paste", preventTextTransfer);
testArea.addEventListener("drop", preventTextTransfer);
testArea.addEventListener("beforeinput", event => {
    if (event.inputType === "insertFromPaste" || event.inputType === "insertFromDrop") preventTextTransfer(event);
});

renderHighScores();
setMotionMode(loadMotionMode());
resetTest(false);

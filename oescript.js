"use strict";

/* ============================================================
   SETTINGS - change these for your tests
   ============================================================ */
const CONFIG = {
  defaultTitle: "Property Preservation Processor Training",
  defaultTestFile: "question.json", // or open index.html?test=other.json
  correctMark: 1,
  autoAdvanceMs: 1200, // pause after answering before moving on
  shareUrl: "https://taufiqpias.github.io/Proppres/index.html", // used by the "Copy Link" button
  homeUrl: "/Proppres/index.html",
  // Paste the Web App URL you get after deploying Code.gs
  sheetUrl:
    "https://script.google.com/macros/s/AKfycbxuqlId_s8yebLncLk-IHSAqOUSCQ2xbiVQ--9W7QZDajLS---tBMOKU_Ckdcll_IIlHA/exec",
};

/* ============================================================
   State
   ============================================================ */
let questions = [];
let userAnswers = [];
let visited = new Set();
let current = 0;
let testFile = CONFIG.defaultTestFile;
let examTitle = CONFIG.defaultTitle;
let advanceTimer = null;
let notifyTimer = null;
let examActive = false;
let finished = false;
let student = { name: "" };
let result = null;
const boardToken = {};

const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(2, "0");
const escapeHtml = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

/* ============================================================
   Load
   ============================================================ */
function getTestFile() {
  const t = new URLSearchParams(location.search).get("test");
  return t && /^[\w\-]+\.json$/.test(t) ? t : CONFIG.defaultTestFile;
}

async function initExam() {
  testFile = getTestFile();
  bindEvents();

  try {
    const res = await fetch(testFile, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!Array.isArray(data.questions) || data.questions.length === 0) {
      throw new Error("No questions found");
    }

    questions = data.questions.slice();
    examTitle = data.testTitle || CONFIG.defaultTitle;
    userAnswers = Array(questions.length).fill(null);

    const n = questions.length;
    const marks = n * CONFIG.correctMark;

    document.title = examTitle;
    $("exam-title").textContent = examTitle;
    $("bar-title").textContent = examTitle;
    $("exam-date").textContent =
      data.date ||
      new Date().toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
      });
    ["chip-questions", "info-questions", "total-questions"].forEach(
      (id) => ($(id).textContent = n),
    );
    ["chip-marks", "info-marks"].forEach((id) => ($(id).textContent = marks));
    $("start-btn").disabled = false;
    $("results-btn").disabled = false;
  } catch (error) {
    console.error("Error loading questions:", error);
    $("start-error").textContent =
      "Could not load the questions. Check your internet connection and refresh the page.";
  }
}

function bindEvents() {
  $("start-form").addEventListener("submit", (e) => {
    e.preventDefault();
    startExam();
  });
  $("next-btn").addEventListener("click", nextQuestion);
  $("prev-btn").addEventListener("click", () => goTo(current - 1));
  $("skip-btn").addEventListener("click", skipQuestion);
  $("review-btn").addEventListener("click", goToSkipped);
  $("submit-btn").addEventListener("click", requestSubmit);
  $("confirm-cancel").addEventListener(
    "click",
    () => ($("confirm-modal").hidden = true),
  );
  $("confirm-ok").addEventListener("click", finishExam);
  $("home-btn").addEventListener(
    "click",
    () => (window.location.href = CONFIG.homeUrl),
  );
  $("retry-btn").addEventListener("click", sendToSheet);
  $("results-btn").addEventListener("click", openResults);
  $("rm-refresh").addEventListener("click", () => loadBoard("modal"));
  $("rm-close").addEventListener("click", closeResults);
  $("rm-done").addEventListener("click", closeResults);
  $("results-modal").addEventListener("click", (e) => {
    if (e.target === $("results-modal")) closeResults();
  });
  $("lb-refresh").addEventListener("click", () => loadBoard("result"));
  $("copy-link-btn").addEventListener("click", copyLink);
  // (i) buttons in the results tables (phone view): show / hide the details
  document.addEventListener("click", (e) => {
    const btn = e.target.closest(".info-btn");
    if (!btn) return;
    const row = btn.closest("tr");
    const detail = row.nextElementSibling;
    if (!detail) return;
    const open = !detail.classList.contains("open");
    detail.classList.toggle("open", open);
    row.classList.toggle("expanded", open);
    btn.setAttribute("aria-expanded", String(open));
  });
  $("palette").addEventListener("click", (e) => {
    const btn = e.target.closest(".pal");
    if (btn) goTo(Number(btn.dataset.i));
  });
  $("question-container").addEventListener("click", (e) => {
    const opt = e.target.closest(".option");
    if (opt) selectOption(Number(opt.dataset.index));
  });
  document.addEventListener("keydown", onKeyDown);
  window.addEventListener("beforeunload", (e) => {
    if (examActive) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
}

/* ============================================================
   Start
   ============================================================ */
function startExam() {
  const name = $("student-name").value.trim();
  if (!name) {
    $("start-error").textContent = "Please enter your name.";
    return;
  }
  $("start-error").textContent = "";
  student = { name };

  userAnswers = Array(questions.length).fill(null);
  visited = new Set();
  current = 0;
  $("bar-title").textContent = examTitle;

  $("start-screen").hidden = true;
  $("exam-screen").hidden = false;
  window.scrollTo(0, 0);

  examActive = true;
  goTo(0, false);
}

/* ============================================================
   Questions
   ============================================================ */
function goTo(i, allowScroll = true) {
  if (i < 0 || i >= questions.length) return;
  clearTimeout(advanceTimer);
  current = i;
  visited.add(i);
  renderQuestion();
  updateChrome();
  if (allowScroll) {
    const box = $("question-container").getBoundingClientRect();
    if (box.top < 90 || box.top > window.innerHeight * 0.6) {
      $("question-container").scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  }
}

function renderQuestion() {
  const q = questions[current];
  $("question-container").innerHTML = `
    <div class="question">${current + 1}. ${q.question}</div>
    ${q.image ? `<div class="q-image"><img src="${q.image}" alt="Picture for question ${current + 1}" draggable="false" /></div>` : ""}
    <div class="options">
      ${q.options
        .map(
          (option, index) => `
        <button type="button" class="option" data-index="${index}">
          <span class="option-label">${String.fromCharCode(65 + index)}</span>
          <span class="option-text">${option}</span>
        </button>`,
        )
        .join("")}
    </div>`;

  // Already answered (e.g. coming back to it): show the locked choice
  if (userAnswers[current] !== null) markSelected(userAnswers[current]);
}

function selectOption(index) {
  if (!examActive || userAnswers[current] !== null) return;

  userAnswers[current] = index;
  markSelected(index);
  updateChrome();

  const answeredIndex = current;
  advanceTimer = setTimeout(() => {
    if (current !== answeredIndex) return;
    const target = findNext((i) => userAnswers[i] === null);
    if (target !== -1) {
      goTo(target);
    } else {
      showNotification(
        "All questions answered. Press Submit exam when you are ready.",
        true,
      );
      $("submit-btn").scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, CONFIG.autoAdvanceMs);
}

// Lock the options and highlight the student's choice.
// It does NOT say whether the answer is right: answers are in the PDF only.
function markSelected(selectedIndex) {
  const options = document.querySelectorAll(".option");
  options.forEach((o) => o.classList.add("locked"));
  options[selectedIndex].classList.add("selected");
}

// Next index (wrapping around) that satisfies the test, or -1
function findNext(test) {
  const n = questions.length;
  for (let k = 1; k < n; k++) {
    const i = (current + k) % n;
    if (test(i)) return i;
  }
  return -1;
}

function nextQuestion() {
  if (current === questions.length - 1) {
    requestSubmit();
    return;
  }
  if (userAnswers[current] === null) {
    showNotification("Select an answer, or press Skip to come back later.");
    return;
  }
  goTo(current + 1);
}

function skipQuestion() {
  if (userAnswers[current] !== null) return;
  if (current < questions.length - 1) {
    goTo(current + 1);
    return;
  }
  const target = findNext((i) => userAnswers[i] === null);
  if (target === -1) {
    showNotification("No other unanswered questions. Use Submit exam.");
  } else {
    goTo(target);
  }
}

function goToSkipped() {
  const target = findNext((i) => userAnswers[i] === null && visited.has(i));
  if (target !== -1) goTo(target);
}

/* ============================================================
   Navigator + top bar
   ============================================================ */
function updateChrome() {
  const n = questions.length;
  const answeredHere = userAnswers[current] !== null;
  let answered = 0;
  let skipped = 0;

  $("palette").innerHTML = questions
    .map((_, i) => {
      const isAnswered = userAnswers[i] !== null;
      const isSkipped = !isAnswered && visited.has(i) && i !== current;
      if (isAnswered) answered++;
      if (isSkipped) skipped++;
      const state = isAnswered ? "answered" : isSkipped ? "skipped" : "unseen";
      return `<button type="button" class="pal ${state}${i === current ? " current" : ""}" data-i="${i}" aria-label="Question ${i + 1}, ${state}"${i === current ? ' aria-current="true"' : ""}>${i + 1}</button>`;
    })
    .join("");

  $("count-answered").textContent = answered;
  $("count-skipped").textContent = skipped;
  $("count-unseen").textContent = n - answered - skipped;
  $("review-label").textContent = skipped
    ? `Go to skipped (${skipped})`
    : "No skipped questions";
  $("review-btn").disabled = skipped === 0;

  $("q-counter").textContent =
    `Question ${current + 1} of ${n}  \u2022  ${answered} answered`;
  $("progress").style.width = `${(answered / n) * 100}%`;

  $("prev-btn").style.visibility = current === 0 ? "hidden" : "visible";
  $("skip-btn").disabled = answeredHere;

  const next = $("next-btn");
  if (current === n - 1) {
    next.innerHTML = 'Submit <i class="fas fa-paper-plane"></i>';
    next.classList.add("btn-submit");
    next.classList.remove("btn-next");
  } else {
    next.innerHTML = 'Next <i class="fas fa-arrow-right"></i>';
    next.classList.remove("btn-submit");
    next.classList.add("btn-next");
  }
}

function onKeyDown(e) {
  if (e.key === "Escape" && !$("results-modal").hidden) {
    closeResults();
    return;
  }
  if (e.key === "Escape" && !$("confirm-modal").hidden) {
    $("confirm-modal").hidden = true;
    return;
  }
  if (!examActive || !$("confirm-modal").hidden) return;
  if (e.target.matches("input, textarea") || e.ctrlKey || e.metaKey || e.altKey)
    return;

  const key = e.key.toLowerCase();
  const count = questions[current].options.length;
  const byNumber = "1234".indexOf(key);
  const byLetter = "abcd".indexOf(key);
  const idx = byNumber !== -1 ? byNumber : byLetter;
  if (idx !== -1 && idx < count) {
    selectOption(idx);
  } else if (e.key === "ArrowRight") {
    goTo(current + 1);
  } else if (e.key === "ArrowLeft") {
    goTo(current - 1);
  }
}

/* ============================================================
   Submit + results
   ============================================================ */
function requestSubmit() {
  const left = userAnswers.filter((a) => a === null).length;
  $("confirm-text").textContent = left
    ? `You still have ${left} unanswered question${left > 1 ? "s" : ""}. They will score 0.`
    : "You have answered every question. Ready to submit?";
  $("confirm-modal").hidden = false;
  $("confirm-ok").focus();
}

function computeResult() {
  let correct = 0;
  let wrong = 0;
  userAnswers.forEach((a, i) => {
    if (a === null) return;
    if (a === questions[i].correct) correct++;
    else wrong++;
  });

  const n = questions.length;
  const unanswered = n - correct - wrong;
  const score = correct * CONFIG.correctMark;
  const totalMarks = n * CONFIG.correctMark;
  const percentage = (score / totalMarks) * 100;

  return {
    submissionId: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    test: examTitle,
    name: student.name,
    score: Number(score.toFixed(2)),
    totalMarks,
    correct,
    wrong,
    unanswered,
    percentage: Number(percentage.toFixed(1)),
    answers: userAnswers
      .map(
        (a, i) => `${i + 1}:${a === null ? "-" : String.fromCharCode(65 + a)}`,
      )
      .join(" "),
  };
}

function finishExam() {
  if (finished) return;
  finished = true;
  examActive = false;
  clearTimeout(advanceTimer);
  $("confirm-modal").hidden = true;

  result = computeResult();

  $("score").textContent = `${result.score}/${result.totalMarks}`;
  $("res-name").textContent = result.name;
  $("correct-answers").textContent =
    `${result.correct} (${result.wrong} incorrect)`;
  $("unanswered").textContent = result.unanswered;
  $("percentage").textContent = `${result.percentage.toFixed(1)}%`;

  const p = result.percentage;
  $("score-text").textContent =
    p >= 90
      ? "Outstanding performance!"
      : p >= 75
        ? "Excellent work!"
        : p >= 60
          ? "Good job!"
          : p >= 50
            ? "You passed! Keep practicing!"
            : "Keep studying and try again!";

  $("exam-screen").hidden = true;
  $("result-screen").hidden = false;
  window.scrollTo(0, 0);

  sendToSheet();
}

/* ============================================================
   Google Sheet: send the result, and read everyone's results back
   ============================================================ */
const sheetReady = () =>
  Boolean(CONFIG.sheetUrl) && !CONFIG.sheetUrl.includes("PASTE_");

function setSync(state, text) {
  const el = $("sync-status");
  el.className = `sync ${state}`;
  el.textContent = text;
  $("retry-btn").hidden = state !== "error";
}

async function sendToSheet() {
  if (!sheetReady()) {
    console.warn("CONFIG.sheetUrl is not set, so the result was not sent.");
    setSync(
      "error",
      "Result not sent: the Google Sheet link has not been set up yet.",
    );
    $("retry-btn").hidden = true;
    loadBoard("result");
    return;
  }

  setSync("pending", "Sending your result\u2026");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);

  try {
    // No custom headers, so the browser sends a "simple" request that Apps Script accepts
    const res = await fetch(CONFIG.sheetUrl, {
      method: "POST",
      body: JSON.stringify(result),
      signal: controller.signal,
    });
    const data = await res.json();
    if (data.status !== "ok")
      throw new Error(data.message || "Unexpected response");
    setSync("ok", "Your result has been added to the leaderboard.");
  } catch (error) {
    console.error("Could not send result:", error);
    setSync(
      "error",
      "Your result could not be sent. Check your internet connection and try again.",
    );
  } finally {
    clearTimeout(timeout);
  }
  loadBoard("result");
}

/* ============================================================
   Results table (all participants, from the Google Sheet)
   Order: highest score first; same score -> earlier submission first.
   ============================================================ */
const BOARDS = {
  modal: { status: "rm-status", wrap: "rm-wrap", body: "rm-body" },
  result: { status: "lb-status", wrap: "lb-wrap", body: "leaderboard-body" },
};

function sortResults(rows) {
  return rows
    .map((r) => ({
      ...r,
      score: Number(r.score) || 0,
      correct: Number(r.correct) || 0,
      wrong: Number(r.wrong) || 0,
      unanswered: Number(r.unanswered) || 0,
      percentage: Number(r.percentage) || 0,
      ts: Number(r.ts) || 0,
    }))
    .sort((a, b) => b.score - a.score || a.ts - b.ts);
}

// 1 -> "1st", 2 -> "2nd", 3 -> "3rd", 11 -> "11th", 21 -> "21st"
function ordinal(n) {
  const r100 = n % 100;
  if (r100 >= 11 && r100 <= 13) return `${n}th`;
  return `${n}${{ 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th"}`;
}

async function fetchResults() {
  if (!sheetReady()) throw new Error("not-configured");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const url = `${CONFIG.sheetUrl}?action=results&test=${encodeURIComponent(examTitle)}`;
    const res = await fetch(url, {
      signal: controller.signal,
      cache: "no-store",
    });
    const data = await res.json();
    if (data.status !== "ok") throw new Error(data.message || "bad-response");
    return sortResults(Array.isArray(data.results) ? data.results : []);
  } finally {
    clearTimeout(timeout);
  }
}

function boardRowHtml(r, i, myId) {
  const total = Number(r.totalMarks) || questions.length * CONFIG.correctMark;
  const mine = Boolean(myId) && r.submissionId === myId;
  const cls = [i < 3 ? `top${i + 1}` : "", mine ? "me" : ""]
    .filter(Boolean)
    .join(" ");
  const pct = `${r.percentage.toFixed(1)}%`;
  const pos = ordinal(i + 1);
  const attr = (extra) => {
    const c = [extra, cls].filter(Boolean).join(" ");
    return c ? ` class="${c}"` : "";
  };
  // On phones only Name, Class, Score and Time Taken show; the (i) button
  // reveals the rest in the detail row underneath.
  return `
    <tr${attr("main")}>
      <td>${escapeHtml(r.name)}</td>
      <td>${r.score}</td>
      <td class="x">${total}</td>
      <td class="x">${r.correct}</td>
      <td class="x">${r.wrong}</td>
      <td class="x">${r.unanswered}</td>
      <td class="x">${pct}</td>
      <td class="rank">${pos}</td>
      <td class="info-cell">
        <button type="button" class="info-btn" aria-expanded="false" aria-label="More information about ${escapeHtml(r.name)}">
          <i class="fas fa-circle-info"></i>
        </button>
      </td>
    </tr>
    <tr${attr("detail-row")}>
      <td colspan="4">
        <dl class="detail-list">
          <div><dt>Total Marks</dt><dd>${total}</dd></div>
          <div><dt>Correct</dt><dd>${r.correct}</dd></div>
          <div><dt>Wrong</dt><dd>${r.wrong}</dd></div>
          <div><dt>Unanswered</dt><dd>${r.unanswered}</dd></div>
          <div><dt>Percentage</dt><dd>${pct}</dd></div>
        </dl>
      </td>
    </tr>`;
}

async function loadBoard(which) {
  const ids = BOARDS[which];
  const status = $(ids.status);
  const wrap = $(ids.wrap);
  const token = (boardToken[which] = (boardToken[which] || 0) + 1);

  status.textContent = "Loading results\u2026";
  status.hidden = false;
  wrap.hidden = true;

  try {
    const rows = await fetchResults();
    if (token !== boardToken[which]) return;
    if (which === "modal") {
      $("results-sub").textContent =
        `${examTitle} \u2022 ${rows.length} participant${rows.length === 1 ? "" : "s"}`;
    }
    if (!rows.length) {
      status.textContent = "No results yet. Be the first to finish this exam!";
      return;
    }
    const myId = result ? result.submissionId : null;
    $(ids.body).innerHTML = rows
      .map((r, i) => boardRowHtml(r, i, myId))
      .join("");
    status.hidden = true;
    wrap.hidden = false;
  } catch (error) {
    if (token !== boardToken[which]) return;
    console.error("Could not load results:", error);
    status.textContent = !sheetReady()
      ? "Results are not available: the Google Sheet link has not been set up yet."
      : "Could not load results. Check your internet connection and press Refresh.";
  }
}

async function copyLink() {
  const btn = $("copy-link-btn");
  const label = $("copy-link-label");
  let ok = false;
  try {
    await navigator.clipboard.writeText(CONFIG.shareUrl);
    ok = true;
  } catch (e) {
    // Fallback for browsers that block the clipboard API
    const t = document.createElement("textarea");
    t.value = CONFIG.shareUrl;
    t.setAttribute("readonly", "");
    t.style.cssText = "position:fixed;top:0;left:0;opacity:0;";
    document.body.appendChild(t);
    t.select();
    try {
      ok = document.execCommand("copy");
    } catch (err) {
      ok = false;
    }
    t.remove();
  }
  if (ok) {
    label.textContent = "Copied!";
    btn.classList.add("copied");
    setTimeout(() => {
      label.textContent = "Copy Link";
      btn.classList.remove("copied");
    }, 2000);
  } else {
    showNotification("Could not copy. Link: " + CONFIG.shareUrl);
  }
}

function openResults() {
  $("results-sub").textContent = examTitle;
  $("results-modal").hidden = false;
  $("rm-close").focus();
  loadBoard("modal");
}

function closeResults() {
  $("results-modal").hidden = true;
}

/* ============================================================
   Notification
   ============================================================ */
function showNotification(message, isSuccess = false) {
  const box = $("notification");
  $("notification-text").textContent = message;
  box.className = isSuccess ? "notification success" : "notification";
  box.classList.add("show");
  clearTimeout(notifyTimer);
  notifyTimer = setTimeout(() => box.classList.remove("show"), 3500);
}

document.addEventListener("DOMContentLoaded", initExam);

/* oeprotect.js - discourages copying of exam content.
   Load this BEFORE oescript.js. Name/class inputs stay fully usable. */
(() => {
  "use strict";

  // 1. CSS: no text selection, no long-press menu, blank print output
  const style = document.createElement("style");
  style.textContent = `
    body {
      -webkit-user-select: none;
      user-select: none;
      -webkit-touch-callout: none;
    }
    input, textarea {
      -webkit-user-select: text;
      user-select: text;
    }
    img { -webkit-user-drag: none; }
    @media print {
      body * { display: none !important; }
      body::before {
        content: "Printing is disabled.";
        display: block;
        padding: 40px;
        font: 20px sans-serif;
      }
    }
  `;
  document.head.appendChild(style);

  const isField = (el) =>
    el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA");

  // 2. Block copy / cut / select / drag / right-click outside input fields
  ["copy", "cut", "selectstart", "dragstart", "contextmenu"].forEach((type) =>
    document.addEventListener(
      type,
      (e) => {
        if (!isField(e.target)) e.preventDefault();
      },
      true,
    ),
  );

  // 3. Block shortcuts: copy, select all, save, print, view-source, devtools
  document.addEventListener(
    "keydown",
    (e) => {
      const k = e.key.toLowerCase();
      const ctrl = e.ctrlKey || e.metaKey;
      const field = isField(e.target);

      const blocked =
        e.key === "F12" ||
        (ctrl && e.shiftKey && ["i", "j", "c"].includes(k)) ||
        (ctrl && ["u", "s", "p"].includes(k)) ||
        (!field && ctrl && ["c", "x", "a"].includes(k)) ||
        e.key === "PrintScreen";

      if (blocked) {
        e.preventDefault();
        e.stopPropagation();
        if (e.key === "PrintScreen" && navigator.clipboard) {
          navigator.clipboard.writeText("").catch(() => {});
        }
      }
    },
    true,
  );
})();

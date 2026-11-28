(() => {
  const STORAGE_USERS_KEY = "steady_wellness_users_v1";
  const STORAGE_DATA_PREFIX = "steady_wellness_data_v1_";
  const SESSION_KEY = "steady_wellness_session_v1";

  const FOCUS_PRESETS = {
    steady_energy: {
      label: "Steady Energy",
      metricTitle: "Afternoon Energy Cue (1–5 rating around 3:00 PM)",
      metricDesc:
        "Once each afternoon, pause for 10 seconds and rate your energy from 1 (drained) to 5 (steady). Notice which habits correlate with fewer slumps.",
      habits: [
        {
          title: "10-minute morning daylight + water check-in",
          cue: "Right after waking or before opening work messages",
          why: "Helps anchor alertness early without adding prep work."
        },
        {
          title: "Protein + fiber anchor at lunch, then 5-min walk",
          cue: "Immediately after finishing midday meal",
          why: "Blunts post-lunch sluggishness using home or desk-friendly movement."
        },
        {
          title: "3-minute mid-afternoon reset (stretch + water)",
          cue: "At your typical afternoon slump window (e.g., 2:30–3:30 PM)",
          why: "Replaces extra caffeine with a brief physical state change."
        }
      ]
    },
    stress_recovery: {
      label: "Stress Recovery",
      metricTitle: "Evening Transition Cue (1–5 calm rating after workday)",
      metricDesc:
        "Rate how mentally settled you feel 30 minutes after finishing your main responsibilities (1 = wired, 5 = unwound).",
      habits: [
        {
          title: "2-minute slow exhale breathing (longer exhale than inhale)",
          cue: "When closing your laptop or finishing your shift",
          why: "Creates a clear boundary between work and personal time."
        },
        {
          title: "10-minute screen-free decompression walk or stretch",
          cue: "Right before dinner or evening chores",
          why: "Discharges physical tension without requiring equipment or a gym."
        },
        {
          title: "2-line brain dump for tomorrow's top priority",
          cue: "Before brushing teeth at night",
          why: "Reduces bedtime rumination about unfinished tasks."
        }
      ]
    },
    better_sleep: {
      label: "Better Sleep",
      metricTitle: "Wind-Down Consistency Cue (1–5 readiness for sleep)",
      metricDesc:
        "Log how smoothly you transitioned into rest (1 = rushed/alert, 5 = calm wind-down started on time).",
      habits: [
        {
          title: "Consistent caffeine cutoff check",
          cue: "8–10 hours before target bedtime (usually early afternoon)",
          why: "Protects deeper rest without changing your morning coffee ritual."
        },
        {
          title: "15-minute dim-light wind-down buffer",
          cue: "Set a gentle alarm 30 minutes before bed",
          why: "Replaces doomscrolling with low-stimulation reading, stretching, or tidying."
        },
        {
          title: "Fixed wake-time anchor (within 45 min on weekends)",
          cue: "First alarm of the morning",
          why: "Builds natural sleep drive for the following night."
        }
      ]
    },
    balanced_nutrition: {
      label: "Balanced Nutrition",
      metricTitle: "Meal Satisfaction Cue (1–5 balanced fullness after dinner)",
      metricDesc:
        "Check in after your main evening meal: 1 = overly hungry/rushed, 5 = comfortably nourished and steady.",
      habits: [
        {
          title: "Add 1 fist-sized veggie or whole-food side to lunch",
          cue: "While plating your midday meal",
          why: "Additive focus feels sustainable and works with vegetarian or home meals."
        },
        {
          title: "Keep a visible water bottle + high-protein snack nearby",
          cue: "When sitting down for your work block",
          why: "Prevents skipped meals that trigger late-evening grazing."
        },
        {
          title: "15-minute weekend prep for 2 easy weekday staples",
          cue: "Sunday afternoon or grocery unpack",
          why: "Reduces decision fatigue on busy weeknights."
        }
      ]
    }
  };

  const DEFAULT_CONTEXT = {
    focus: "steady_energy",
    routine: "Desk job 9 AM–6 PM, busy evenings",
    timeCommit: "15–20 min on weekdays, 45 min on weekends",
    constraints: "Vegetarian meals, home-friendly habits, no gym membership",
    friction: "Afternoon energy slumps and inconsistent wind-down"
  };

  let currentUser = null;
  let userState = null;
  let medTimerId = null;
  const notifiedMedKeys = new Set();

  // Helpers
  const $ = (id) => document.getElementById(id);

  function toLocalIso(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function getLast7Days() {
    const days = [];
    const today = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const iso = toLocalIso(d);
      const label = d.toLocaleDateString(undefined, { weekday: "short" });
      days.push({ iso, label, isToday: i === 0 });
    }
    return days;
  }

  function todayIso() {
    return toLocalIso(new Date());
  }

  async function hashPassword(password, salt) {
    const input = `${salt}:${password}`;
    if (window.crypto && window.crypto.subtle) {
      const data = new TextEncoder().encode(input);
      const digest = await window.crypto.subtle.digest("SHA-256", data);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    }
    // Lightweight fallback if crypto.subtle is unavailable in restricted contexts
    let hash = 0;
    for (let i = 0; i < input.length; i++) {
      hash = (hash << 5) - hash + input.charCodeAt(i);
      hash |= 0;
    }
    return `fb_${Math.abs(hash).toString(16)}`;
  }

  function randomSalt() {
    return Math.random().toString(36).slice(2, 10);
  }

  function loadUsers() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_USERS_KEY)) || [];
    } catch {
      return [];
    }
  }

  function saveUsers(users) {
    localStorage.setItem(STORAGE_USERS_KEY, JSON.stringify(users));
  }

  function getSessionEmail() {
    return localStorage.getItem(SESSION_KEY) || sessionStorage.getItem(SESSION_KEY);
  }

  function setSession(email, remember) {
    localStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(SESSION_KEY);
    if (remember) {
      localStorage.setItem(SESSION_KEY, email);
    } else {
      sessionStorage.setItem(SESSION_KEY, email);
    }
  }

  function clearSession() {
    localStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(SESSION_KEY);
  }

  function buildTailoredPlan(ctx) {
    const preset = FOCUS_PRESETS[ctx.focus] || FOCUS_PRESETS.steady_energy;
    const constraintsLower = (ctx.constraints || "").toLowerCase();
    const frictionLower = (ctx.friction || "").toLowerCase();

    const habits = preset.habits.map((h, idx) => {
      let title = h.title;
      if (idx === 1 && constraintsLower.includes("vegetarian") && ctx.focus === "steady_energy") {
        title = "Plant-protein + fiber lunch (lentils, tofu, or yogurt) + 5-min walk";
      }
      if (idx === 2 && frictionLower.includes("wind-down") && ctx.focus === "steady_energy") {
        title = "10-min evening screen-off wind-down cue before bed";
      }
      return {
        id: `habit_${idx + 1}`,
        title,
        cue: h.cue,
        why: h.why,
        isCustom: false
      };
    });

    const weeklyOutline = [
      `Mon–Wed (Anchor): Practice Habits 1 & 2 within your ${ctx.timeCommit || "weekday"} budget; keep evenings low-friction.`,
      `Thu–Fri (Check-In): Repeat your 3 micro-habits and note what helped with "${ctx.friction || "your main friction"}".`,
      `Sat–Sun (Flex & Prep): Use your longer weekend window for light movement or prep suited to (${ctx.constraints || "your preferences"})—skip perfection.`
    ];

    return {
      metricTitle: preset.metricTitle,
      metricDesc: preset.metricDesc,
      habits,
      weeklyOutline
    };
  }

  function createInitialUserData(ctx = DEFAULT_CONTEXT, includeSampleMed = false) {
    const plan = buildTailoredPlan(ctx);
    return {
      context: { ...ctx },
      plan: {
        metricTitle: plan.metricTitle,
        metricDesc: plan.metricDesc,
        weeklyOutline: plan.weeklyOutline
      },
      habits: plan.habits,
      logs: {},       // { "YYYY-MM-DD": { habitId: true } }
      metricLogs: {}, // { "YYYY-MM-DD": 1..5 }
      medications: includeSampleMed
        ? [
            {
              id: "med_sample_1",
              name: "Vitamin D3",
              dosage: "1 softgel",
              time: "09:00",
              note: "With breakfast",
              enabled: true
            }
          ]
        : [],
      medLogs: {},    // { "YYYY-MM-DD": { medId: "09:05" } }
      medSnooze: {}   // { "YYYY-MM-DD": { medId: epochMs } }
    };
  }

  function normalizeUserData(data) {
    if (!Array.isArray(data.medications)) data.medications = [];
    if (!data.medLogs || typeof data.medLogs !== "object") data.medLogs = {};
    if (!data.medSnooze || typeof data.medSnooze !== "object") data.medSnooze = {};
    return data;
  }

  function loadUserData(email) {
    const key = STORAGE_DATA_PREFIX + email.toLowerCase();
    try {
      const raw = localStorage.getItem(key);
      if (raw) return normalizeUserData(JSON.parse(raw));
    } catch {
      // ignore parse errors
    }
    const fresh = createInitialUserData();
    saveUserData(email, fresh);
    return fresh;
  }

  function saveUserData(email, data) {
    const key = STORAGE_DATA_PREFIX + email.toLowerCase();
    localStorage.setItem(key, JSON.stringify(data));
  }

  async function ensureDemoUser() {
    const users = loadUsers();
    const demoEmail = "demo@wellness.local";
    if (!users.some((u) => u.email === demoEmail)) {
      const salt = randomSalt();
      const passwordHash = await hashPassword("wellness123", salt);
      users.push({
        name: "Alex (Demo)",
        email: demoEmail,
        salt,
        passwordHash
      });
      saveUsers(users);
      saveUserData(demoEmail, createInitialUserData(DEFAULT_CONTEXT, true));
    }
  }

  // Auth UI
  function switchAuthTab(mode) {
    const isLogin = mode === "login";
    $("tab-login").classList.toggle("active", isLogin);
    $("tab-register").classList.toggle("active", !isLogin);
    $("tab-login").setAttribute("aria-selected", String(isLogin));
    $("tab-register").setAttribute("aria-selected", String(!isLogin));
    $("login-form").hidden = !isLogin;
    $("register-form").hidden = isLogin;
    $("login-error").hidden = true;
    $("register-error").hidden = true;
  }

  function showError(elId, msg) {
    const el = $(elId);
    el.textContent = msg;
    el.hidden = false;
  }

  async function handleLogin(email, password, remember) {
    const cleanEmail = email.trim().toLowerCase();
    const users = loadUsers();
    const user = users.find((u) => u.email === cleanEmail);
    if (!user) {
      showError("login-error", "No account found for that email.");
      return;
    }
    const checkHash = await hashPassword(password, user.salt);
    if (checkHash !== user.passwordHash) {
      showError("login-error", "Incorrect password. Please try again.");
      return;
    }
    setSession(user.email, remember);
    openDashboard(user);
  }

  async function handleRegister(name, email, password) {
    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanName || !cleanEmail.includes("@") || password.length < 6) {
      showError("register-error", "Enter your name, a valid email, and a password of at least 6 characters.");
      return;
    }
    const users = loadUsers();
    if (users.some((u) => u.email === cleanEmail)) {
      showError("register-error", "An account with this email already exists.");
      return;
    }
    const salt = randomSalt();
    const passwordHash = await hashPassword(password, salt);
    const newUser = { name: cleanName, email: cleanEmail, salt, passwordHash };
    users.push(newUser);
    saveUsers(users);
    saveUserData(cleanEmail, createInitialUserData(DEFAULT_CONTEXT));
    setSession(cleanEmail, true);
    openDashboard(newUser);
  }

  function openDashboard(user) {
    currentUser = user;
    userState = loadUserData(user.email);
    $("auth-view").hidden = true;
    $("dashboard-view").hidden = false;
    $("user-display-name").textContent = user.name;
    $("user-display-email").textContent = user.email;
    $("user-avatar").textContent = (user.name[0] || "U").toUpperCase();
    populateContextForm();
    renderAll();
    startMedScheduler();
  }

  function signOut() {
    stopMedScheduler();
    clearSession();
    currentUser = null;
    userState = null;
    $("med-alert-banner").hidden = true;
    $("dashboard-view").hidden = true;
    $("auth-view").hidden = false;
    $("login-password").value = "";
  }

  // Dashboard Rendering
  function populateContextForm() {
    const ctx = userState.context || DEFAULT_CONTEXT;
    $("ctx-focus").value = ctx.focus || "steady_energy";
    $("ctx-routine").value = ctx.routine || "";
    $("ctx-time").value = ctx.timeCommit || "";
    $("ctx-constraints").value = ctx.constraints || "";
    $("ctx-friction").value = ctx.friction || "";
  }

  function renderGuideSummary() {
    $("metric-title").textContent = userState.plan.metricTitle;
    $("metric-desc").textContent = userState.plan.metricDesc;

    const outlineEl = $("weekly-outline");
    outlineEl.innerHTML = "";
    userState.plan.weeklyOutline.forEach((line) => {
      const div = document.createElement("div");
      div.className = "outline-item";
      div.textContent = line;
      outlineEl.appendChild(div);
    });
  }

  function renderTodayHabits() {
    const today = todayIso();
    const dayLog = userState.logs[today] || {};
    $("today-date-label").textContent = new Date().toLocaleDateString(undefined, {
      weekday: "short",
      month: "short",
      day: "numeric"
    });

    const listEl = $("today-habits-list");
    listEl.innerHTML = "";

    userState.habits.forEach((habit) => {
      const checked = Boolean(dayLog[habit.id]);
      const li = document.createElement("li");
      li.className = `habit-item${checked ? " done" : ""}`;

      const label = document.createElement("label");
      label.className = "habit-check-wrap";

      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = checked;
      checkbox.addEventListener("change", () => toggleHabitDay(habit.id, today));

      const textBox = document.createElement("div");
      const title = document.createElement("span");
      title.className = "habit-title";
      title.textContent = habit.title;

      const meta = document.createElement("span");
      meta.className = "habit-meta";
      meta.textContent = habit.cue ? `Cue: ${habit.cue}` : "Daily habit";

      textBox.append(title, meta);
      label.append(checkbox, textBox);
      li.appendChild(label);

      if (habit.isCustom) {
        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "habit-delete";
        delBtn.title = "Remove custom habit";
        delBtn.textContent = "Remove";
        delBtn.addEventListener("click", () => removeHabit(habit.id));
        li.appendChild(delBtn);
      }

      listEl.appendChild(li);
    });
  }

  function renderWeekTable() {
    const days = getLast7Days();
    const thead = $("week-table-head");
    const tbody = $("week-table-body");

    thead.innerHTML = "";
    const headRow = document.createElement("tr");
    const thHabit = document.createElement("th");
    thHabit.textContent = "Habit";
    headRow.appendChild(thHabit);

    days.forEach((d) => {
      const th = document.createElement("th");
      th.textContent = d.isToday ? `${d.label}*` : d.label;
      th.title = d.iso;
      headRow.appendChild(th);
    });
    thead.appendChild(headRow);

    tbody.innerHTML = "";
    userState.habits.forEach((habit) => {
      const tr = document.createElement("tr");
      const tdName = document.createElement("td");
      tdName.textContent = habit.title;
      tr.appendChild(tdName);

      days.forEach((d) => {
        const td = document.createElement("td");
        const btn = document.createElement("button");
        btn.type = "button";
        const isDone = Boolean(userState.logs[d.iso]?.[habit.id]);
        btn.className = `day-cell-btn${isDone ? " checked" : ""}`;
        btn.textContent = isDone ? "✓" : "·";
        btn.setAttribute("aria-label", `${habit.title} on ${d.iso}`);
        btn.addEventListener("click", () => toggleHabitDay(habit.id, d.iso));
        td.appendChild(btn);
        tr.appendChild(td);
      });

      tbody.appendChild(tr);
    });
  }

  function renderMetricLogger() {
    const today = todayIso();
    const currentScore = userState.metricLogs[today] || null;
    $("metric-log-prompt").textContent = userState.plan.metricTitle;
    $("metric-log-status").textContent = currentScore ? `Logged today: ${currentScore}/5` : "Not logged today";

    const container = $("metric-rating-buttons");
    container.innerHTML = "";
    [1, 2, 3, 4, 5].forEach((score) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `rating-btn${currentScore === score ? " active" : ""}`;
      btn.textContent = String(score);
      btn.addEventListener("click", () => {
        userState.metricLogs[today] = score;
        saveUserData(currentUser.email, userState);
        renderStats();
        renderMetricLogger();
      });
      container.appendChild(btn);
    });
  }

  function renderStats() {
    const today = todayIso();
    const totalHabits = userState.habits.length || 1;
    const todayDone = userState.habits.filter((h) => userState.logs[today]?.[h.id]).length;
    $("stat-today").textContent = `${todayDone} / ${userState.habits.length}`;

    const days = getLast7Days();
    let totalChecks = 0;
    const possible = days.length * totalHabits;
    days.forEach((d) => {
      userState.habits.forEach((h) => {
        if (userState.logs[d.iso]?.[h.id]) totalChecks += 1;
      });
    });
    const pct = Math.round((totalChecks / possible) * 100);
    $("stat-weekly").textContent = `${pct}%`;

    const scores = days
      .map((d) => userState.metricLogs[d.iso])
      .filter((v) => typeof v === "number");
    $("stat-metric").textContent = scores.length
      ? `${(scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1)} / 5`
      : "—";
  }

  function parseTimeMinutes(hhmm) {
    const [h, m] = (hhmm || "00:00").split(":").map(Number);
    return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
  }

  function formatTime12h(hhmm) {
    const [hRaw, mRaw] = (hhmm || "00:00").split(":").map(Number);
    const period = hRaw >= 12 ? "PM" : "AM";
    const h = hRaw % 12 || 12;
    return `${h}:${String(mRaw).padStart(2, "0")} ${period}`;
  }

  function nowMinutes() {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  }

  function isMedDue(med, today) {
    if (med.enabled === false) return false;
    if (userState.medLogs[today]?.[med.id]) return false;
    const snoozeUntil = userState.medSnooze?.[today]?.[med.id] || 0;
    if (snoozeUntil > Date.now()) return false;
    return nowMinutes() >= parseTimeMinutes(med.time);
  }

  function renderNotificationStatus() {
    const btn = $("enable-notif-btn");
    const statusEl = $("notif-status-text");
    if (!("Notification" in window)) {
      btn.hidden = true;
      statusEl.textContent = "In-app reminder banners are active while this page is open.";
      return;
    }
    if (Notification.permission === "granted") {
      btn.textContent = "Alerts Active";
      btn.disabled = true;
      statusEl.textContent = "Browser notifications and in-app reminders are enabled.";
    } else if (Notification.permission === "denied") {
      btn.textContent = "Alerts Blocked";
      btn.disabled = true;
      statusEl.textContent =
        "Browser notifications are blocked in browser settings; in-app reminder banners still work here.";
    } else {
      btn.textContent = "Enable Alerts";
      btn.disabled = false;
      statusEl.textContent =
        "In-app reminders are active while this page is open. Enable browser notifications for desktop/mobile alerts.";
    }
  }

  function renderMedications() {
    renderNotificationStatus();
    const today = todayIso();
    const listEl = $("med-list");
    listEl.innerHTML = "";

    const sorted = [...userState.medications].sort(
      (a, b) => parseTimeMinutes(a.time) - parseTimeMinutes(b.time)
    );

    if (!sorted.length) {
      const empty = document.createElement("li");
      empty.className = "muted";
      empty.textContent = "No medicine reminders added yet. Add one below.";
      listEl.appendChild(empty);
      return;
    }

    sorted.forEach((med) => {
      const takenTime = userState.medLogs[today]?.[med.id];
      const due = isMedDue(med, today);

      const li = document.createElement("li");
      li.className = `habit-item${takenTime ? " done" : ""}`;

      const label = document.createElement("label");
      label.className = "habit-check-wrap";

      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = Boolean(takenTime);
      checkbox.addEventListener("change", () => toggleMedTaken(med.id));

      const textBox = document.createElement("div");
      const title = document.createElement("span");
      title.className = "habit-title";
      title.textContent = med.dosage ? `${med.name} (${med.dosage})` : med.name;

      const badge = document.createElement("span");
      if (takenTime) {
        badge.className = "med-badge taken";
        badge.textContent = `Taken ${formatTime12h(takenTime)}`;
      } else if (med.enabled === false) {
        badge.className = "med-badge paused";
        badge.textContent = "Paused";
      } else if (due) {
        badge.className = "med-badge due";
        badge.textContent = "Due now";
      }
      if (badge.textContent) title.appendChild(badge);

      const meta = document.createElement("span");
      meta.className = "habit-meta";
      meta.textContent = med.note
        ? `${formatTime12h(med.time)} · ${med.note}`
        : `Scheduled for ${formatTime12h(med.time)}`;

      textBox.append(title, meta);
      label.append(checkbox, textBox);

      const actions = document.createElement("div");
      actions.className = "med-actions";

      const pauseBtn = document.createElement("button");
      pauseBtn.type = "button";
      pauseBtn.className = "btn btn-ghost btn-sm";
      pauseBtn.textContent = med.enabled === false ? "Resume" : "Pause";
      pauseBtn.addEventListener("click", () => toggleMedEnabled(med.id));

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "habit-delete";
      delBtn.textContent = "Remove";
      delBtn.addEventListener("click", () => removeMedication(med.id));

      actions.append(pauseBtn, delBtn);
      li.append(label, actions);
      listEl.appendChild(li);
    });
  }

  function renderDueMedBanner(dueMeds) {
    const banner = $("med-alert-banner");
    banner.innerHTML = "";
    if (!dueMeds.length) {
      banner.hidden = true;
      return;
    }

    banner.hidden = false;
    dueMeds.forEach((med) => {
      const row = document.createElement("div");
      row.className = "med-alert-row";

      const text = document.createElement("div");
      const strong = document.createElement("strong");
      strong.textContent = `Medicine Reminder (${formatTime12h(med.time)}): `;
      const details = document.createElement("span");
      details.textContent = [med.name, med.dosage, med.note].filter(Boolean).join(" · ");
      text.append(strong, details);

      const btns = document.createElement("div");
      btns.className = "med-alert-actions";

      const takeBtn = document.createElement("button");
      takeBtn.type = "button";
      takeBtn.className = "btn btn-primary btn-sm";
      takeBtn.textContent = "Mark Taken";
      takeBtn.addEventListener("click", () => toggleMedTaken(med.id, true));

      const snoozeBtn = document.createElement("button");
      snoozeBtn.type = "button";
      snoozeBtn.className = "btn btn-outline btn-sm";
      snoozeBtn.textContent = "Snooze 10m";
      snoozeBtn.addEventListener("click", () => snoozeMedication(med.id));

      btns.append(takeBtn, snoozeBtn);
      row.append(text, btns);
      banner.appendChild(row);
    });
  }

  function checkMedReminders() {
    if (!currentUser || !userState) return;
    const today = todayIso();
    const dueMeds = userState.medications.filter((med) => isMedDue(med, today));
    renderDueMedBanner(dueMeds);
    renderMedications();

    if ("Notification" in window && Notification.permission === "granted") {
      dueMeds.forEach((med) => {
        const snoozeUntil = userState.medSnooze?.[today]?.[med.id] || 0;
        const notifyKey = `${today}:${med.id}:${snoozeUntil}`;
        if (!notifiedMedKeys.has(notifyKey)) {
          notifiedMedKeys.add(notifyKey);
          new Notification(`Medicine Reminder: ${med.name}`, {
            body: [med.dosage, `Scheduled for ${formatTime12h(med.time)}`, med.note]
              .filter(Boolean)
              .join(" · ")
          });
        }
      });
    }
  }

  function startMedScheduler() {
    stopMedScheduler();
    checkMedReminders();
    medTimerId = setInterval(checkMedReminders, 15000);
  }

  function stopMedScheduler() {
    if (medTimerId) {
      clearInterval(medTimerId);
      medTimerId = null;
    }
  }

  function toggleMedTaken(medId, forceTaken = null) {
    const today = todayIso();
    if (!userState.medLogs[today]) userState.medLogs[today] = {};
    const currentlyTaken = Boolean(userState.medLogs[today][medId]);
    const nextTaken = forceTaken === null ? !currentlyTaken : forceTaken;

    if (nextTaken) {
      const now = new Date();
      const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      userState.medLogs[today][medId] = hhmm;
      if (userState.medSnooze?.[today]) delete userState.medSnooze[today][medId];
    } else {
      delete userState.medLogs[today][medId];
    }
    saveUserData(currentUser.email, userState);
    checkMedReminders();
  }

  function snoozeMedication(medId) {
    const today = todayIso();
    if (!userState.medSnooze[today]) userState.medSnooze[today] = {};
    userState.medSnooze[today][medId] = Date.now() + 10 * 60 * 1000;
    saveUserData(currentUser.email, userState);
    checkMedReminders();
  }

  function toggleMedEnabled(medId) {
    const med = userState.medications.find((m) => m.id === medId);
    if (!med) return;
    med.enabled = med.enabled === false;
    saveUserData(currentUser.email, userState);
    checkMedReminders();
  }

  function removeMedication(medId) {
    userState.medications = userState.medications.filter((m) => m.id !== medId);
    saveUserData(currentUser.email, userState);
    checkMedReminders();
  }

  function renderAll() {
    renderGuideSummary();
    renderTodayHabits();
    renderWeekTable();
    renderMetricLogger();
    renderStats();
    renderMedications();
  }

  function toggleHabitDay(habitId, isoDate) {
    if (!userState.logs[isoDate]) userState.logs[isoDate] = {};
    userState.logs[isoDate][habitId] = !userState.logs[isoDate][habitId];
    saveUserData(currentUser.email, userState);
    renderTodayHabits();
    renderWeekTable();
    renderStats();
  }

  function removeHabit(habitId) {
    userState.habits = userState.habits.filter((h) => h.id !== habitId);
    saveUserData(currentUser.email, userState);
    renderAll();
  }

  // Event Wiring
  function bindEvents() {
    $("tab-login").addEventListener("click", () => switchAuthTab("login"));
    $("tab-register").addEventListener("click", () => switchAuthTab("register"));

    document.querySelectorAll(".toggle-pw").forEach((btn) => {
      btn.addEventListener("click", () => {
        const input = $(btn.dataset.target);
        const show = input.type === "password";
        input.type = show ? "text" : "password";
        btn.textContent = show ? "Hide" : "Show";
      });
    });

    $("login-form").addEventListener("submit", (e) => {
      e.preventDefault();
      handleLogin(
        $("login-email").value,
        $("login-password").value,
        $("remember-me").checked
      );
    });

    $("register-form").addEventListener("submit", (e) => {
      e.preventDefault();
      handleRegister(
        $("reg-name").value,
        $("reg-email").value,
        $("reg-password").value
      );
    });

    $("demo-login-btn").addEventListener("click", async () => {
      await ensureDemoUser();
      handleLogin("demo@wellness.local", "wellness123", true);
    });

    $("logout-btn").addEventListener("click", signOut);

    $("toggle-context-btn").addEventListener("click", () => {
      const form = $("context-form");
      form.hidden = !form.hidden;
      $("toggle-context-btn").textContent = form.hidden ? "Edit Context" : "Hide Form";
    });

    $("open-guide-btn").addEventListener("click", () => {
      $("context-form").hidden = false;
      $("toggle-context-btn").textContent = "Hide Form";
      $("guide-panel").scrollIntoView({ behavior: "smooth" });
    });

    $("context-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const ctx = {
        focus: $("ctx-focus").value,
        routine: $("ctx-routine").value.trim(),
        timeCommit: $("ctx-time").value.trim(),
        constraints: $("ctx-constraints").value.trim(),
        friction: $("ctx-friction").value.trim()
      };
      const plan = buildTailoredPlan(ctx);
      const customHabits = userState.habits.filter((h) => h.isCustom);
      userState.context = ctx;
      userState.plan = {
        metricTitle: plan.metricTitle,
        metricDesc: plan.metricDesc,
        weeklyOutline: plan.weeklyOutline
      };
      userState.habits = [...plan.habits, ...customHabits];
      saveUserData(currentUser.email, userState);
      renderAll();

      const msg = $("plan-saved-msg");
      msg.hidden = false;
      setTimeout(() => {
        msg.hidden = true;
      }, 2200);
    });

    $("add-habit-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const title = $("new-habit-title").value.trim();
      const cue = $("new-habit-cue").value.trim();
      if (!title) return;

      userState.habits.push({
        id: `custom_${Date.now()}`,
        title,
        cue: cue || "Daily check-in",
        why: "Custom habit",
        isCustom: true
      });
      saveUserData(currentUser.email, userState);
      $("new-habit-title").value = "";
      $("new-habit-cue").value = "";
      renderAll();
    });

    $("enable-notif-btn").addEventListener("click", async () => {
      if (!("Notification" in window)) return;
      await Notification.requestPermission();
      renderNotificationStatus();
      checkMedReminders();
    });

    $("add-med-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const name = $("med-name").value.trim();
      const dosage = $("med-dosage").value.trim();
      const time = $("med-time").value;
      const note = $("med-note").value.trim();
      if (!name || !time) return;

      userState.medications.push({
        id: `med_${Date.now()}`,
        name,
        dosage,
        time,
        note,
        enabled: true
      });
      saveUserData(currentUser.email, userState);
      $("med-name").value = "";
      $("med-dosage").value = "";
      $("med-time").value = "";
      $("med-note").value = "";
      checkMedReminders();
    });

    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && currentUser) {
        checkMedReminders();
      }
    });
  }

  async function init() {
    await ensureDemoUser();
    bindEvents();

    const activeEmail = getSessionEmail();
    if (activeEmail) {
      const user = loadUsers().find((u) => u.email === activeEmail);
      if (user) {
        openDashboard(user);
        return;
      }
      clearSession();
    }
  }

  init();
})();
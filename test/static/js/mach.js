(() => {
  "use strict";

  const app = document.getElementById("chat-app");
  if (!app) {
    return;
  }

  const MAX_BODY_LENGTH = 4000;
  const MAX_FILES = 5;
  const MAX_FILE_BYTES = 10 * 1024 * 1024;
  const MAX_TOTAL_BYTES = 25 * 1024 * 1024;
  const POLL_INTERVAL_MS = 4000;
  const TIME_ZONE = "Asia/Ho_Chi_Minh";

  const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp", "gif"]);
  const DOCUMENT_EXTENSIONS = new Set(["pdf", "txt", "csv", "docx", "xlsx", "pptx"]);

  const conversationsUrl = app.dataset.conversationsUrl;
  const messagesUrlTemplate = app.dataset.messagesUrlTemplate;
  const loginUrl = app.dataset.loginUrl || "/accounts/login/";

  const els = {
    newConversationForm: document.getElementById("new-conversation-form"),
    recipientInput: document.getElementById("recipient-email"),
    startChatBtn: document.getElementById("start-chat-btn"),
    newConversationError: document.getElementById("new-conversation-error"),
    railLoading: document.getElementById("rail-loading"),
    railEmpty: document.getElementById("rail-empty"),
    railError: document.getElementById("rail-error"),
    conversationList: document.getElementById("conversation-list"),
    emptyThreadState: document.getElementById("empty-thread-state"),
    focusRecipientBtn: document.getElementById("focus-recipient-btn"),
    activeThread: document.getElementById("active-thread"),
    backToListBtn: document.getElementById("back-to-list-btn"),
    activeRecipient: document.getElementById("active-recipient"),
    threadBanner: document.getElementById("thread-banner"),
    messageScroll: document.getElementById("message-scroll"),
    loadOlderWrap: document.getElementById("load-older-wrap"),
    loadOlderBtn: document.getElementById("load-older-btn"),
    threadLoading: document.getElementById("thread-loading"),
    emptyMessagesState: document.getElementById("empty-messages-state"),
    messageList: document.getElementById("message-list"),
    newMessagesBtn: document.getElementById("new-messages-btn"),
    composerForm: document.getElementById("composer-form"),
    composerError: document.getElementById("composer-error"),
    pendingAttachments: document.getElementById("pending-attachments"),
    pendingSummary: document.getElementById("pending-summary"),
    pendingChipList: document.getElementById("pending-chip-list"),
    fileInput: document.getElementById("file-input"),
    attachBtn: document.getElementById("attach-btn"),
    messageBody: document.getElementById("message-body"),
    sendBtn: document.getElementById("send-btn"),
    charCounter: document.getElementById("char-counter"),
    lightbox: document.getElementById("image-lightbox"),
    lightboxTitle: document.getElementById("lightbox-title"),
    lightboxDownload: document.getElementById("lightbox-download"),
    lightboxClose: document.getElementById("lightbox-close"),
    lightboxImg: document.getElementById("lightbox-img"),
  };

  const state = {
    conversations: [],
    lastRailSignature: "",
    activeConversationId: null,
    threadToken: 0,
    messages: [],
    messageIds: new Set(),
    hasMoreOlder: false,
    isLoadingList: true,
    isLoadingThread: false,
    isLoadingOlder: false,
    isSending: false,
    isPollingThread: false,
    isPollingList: false,
    pendingFiles: [],
    pendingFileCounter: 0,
    threadAbort: null,
    olderAbort: null,
    pollAbort: null,
    listAbort: null,
    pollTimer: null,
    lightboxReturnFocus: null,
  };

  const dayKeyFormatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });

  const timeFormatter = new Intl.DateTimeFormat("vi-VN", {
    timeZone: TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

  const fullDateTimeFormatter = new Intl.DateTimeFormat("vi-VN", {
    timeZone: TIME_ZONE,
    dateStyle: "full",
    timeStyle: "short",
  });

  const shortDateFormatter = new Intl.DateTimeFormat("vi-VN", {
    timeZone: TIME_ZONE,
    day: "2-digit",
    month: "2-digit",
  });

  const shortDateYearFormatter = new Intl.DateTimeFormat("vi-VN", {
    timeZone: TIME_ZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

  const separatorDateFormatter = new Intl.DateTimeFormat("vi-VN", {
    timeZone: TIME_ZONE,
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
  });

  function messagesUrl(conversationId) {
    return messagesUrlTemplate.replace(/\/0\/messages\/(?=$|[?#])/, `/${encodeURIComponent(String(conversationId))}/messages/`);
  }

  function getCsrfToken() {
    const tokenInput = document.querySelector('input[name="csrfmiddlewaretoken"]');
    if (tokenInput && tokenInput.value) {
      return tokenInput.value;
    }
    const prefix = "csrftoken=";
    for (const part of document.cookie.split(";")) {
      const trimmed = part.trim();
      if (trimmed.startsWith(prefix)) {
        return decodeURIComponent(trimmed.slice(prefix.length));
      }
    }
    return "";
  }

  function setAlert(el, message) {
    if (!message) {
      el.textContent = "";
      el.hidden = true;
      return;
    }
    el.textContent = message;
    el.hidden = false;
  }

  function parseDate(isoString) {
    const d = new Date(isoString);
    return Number.isNaN(d.getTime()) ? new Date() : d;
  }

  function getDayKey(date) {
    return dayKeyFormatter.format(date);
  }

  function shiftDayKey(dayKey, deltaDays) {
    const [y, m, d] = dayKey.split("-").map(Number);
    const utc = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
    return getDayKey(utc);
  }

  function formatSeparatorLabel(dayKey, date) {
    const todayKey = getDayKey(new Date());
    if (dayKey === todayKey) {
      return "Hôm nay";
    }
    if (dayKey === shiftDayKey(todayKey, -1)) {
      return "Hôm qua";
    }
    const formatted = separatorDateFormatter.format(date);
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
  }

  function formatRailTime(isoString) {
    if (!isoString) {
      return "";
    }
    const date = parseDate(isoString);
    const dayKey = getDayKey(date);
    const todayKey = getDayKey(new Date());
    if (dayKey === todayKey) {
      return timeFormatter.format(date);
    }
    if (dayKey === shiftDayKey(todayKey, -1)) {
      return "Hôm qua";
    }
    if (dayKey.slice(0, 4) === todayKey.slice(0, 4)) {
      return shortDateFormatter.format(date);
    }
    return shortDateYearFormatter.format(date);
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) {
      return "0 B";
    }
    if (bytes < 1024) {
      return `${bytes} B`;
    }
    if (bytes < 1024 * 1024) {
      const kb = bytes / 1024;
      return `${kb >= 100 ? Math.round(kb) : kb.toFixed(1).replace(".", ",")} KB`;
    }
    const mb = bytes / (1024 * 1024);
    return `${mb.toFixed(1).replace(".", ",")} MiB`;
  }

  function getExtension(filename) {
    const idx = filename.lastIndexOf(".");
    if (idx <= 0 || idx === filename.length - 1) {
      return "";
    }
    return filename.slice(idx + 1).toLowerCase();
  }

  async function apiRequest(url, options = {}) {
    const headers = new Headers(options.headers || {});
    const method = (options.method || "GET").toUpperCase();
    if (method !== "GET" && method !== "HEAD") {
      headers.set("X-CSRFToken", getCsrfToken());
    }

    const response = await fetch(url, {
      credentials: "same-origin",
      ...options,
      headers,
    });

    if (response.status === 401) {
      window.location.assign(`${loginUrl}?next=${encodeURIComponent(window.location.pathname)}`);
      throw new Error("Phiên đăng nhập đã hết hạn.");
    }

    let payload = null;
    const contentType = response.headers.get("Content-Type") || "";
    if (contentType.includes("application/json")) {
      payload = await response.json();
    }

    if (!response.ok) {
      const msg =
        (payload && typeof payload.error === "string" && payload.error) ||
        "Không thể hoàn tất yêu cầu. Vui lòng thử lại.";
      const err = new Error(msg);
      err.status = response.status;
      throw err;
    }

    return payload;
  }

  function sortConversationsInPlace() {
    state.conversations.sort((a, b) => {
      const timeA = Date.parse(a.updated_at || "") || 0;
      const timeB = Date.parse(b.updated_at || "") || 0;
      if (timeB !== timeA) {
        return timeB - timeA;
      }
      return b.id - a.id;
    });
  }

  function upsertConversation(conversation) {
    const idx = state.conversations.findIndex((item) => item.id === conversation.id);
    if (idx >= 0) {
      state.conversations[idx] = conversation;
    } else {
      state.conversations.unshift(conversation);
    }
    sortConversationsInPlace();
    renderConversationRail();
  }

  function buildRailSignature() {
    return JSON.stringify({
      activeId: state.activeConversationId,
      loading: state.isLoadingList,
      items: state.conversations.map((c) => [c.id, c.recipient, c.preview, c.updated_at]),
    });
  }

  function renderConversationRail(force = false) {
    const signature = buildRailSignature();
    if (!force && signature === state.lastRailSignature) {
      return;
    }
    state.lastRailSignature = signature;

    els.railLoading.hidden = !state.isLoadingList;
    els.railEmpty.hidden = state.isLoadingList || state.conversations.length > 0;

    const fragment = document.createDocumentFragment();
    for (const conv of state.conversations) {
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "conv-item";
      const isActive = conv.id === state.activeConversationId;
      if (isActive) {
        btn.classList.add("is-active");
        btn.setAttribute("aria-current", "true");
      }
      btn.dataset.conversationId = String(conv.id);

      const top = document.createElement("div");
      top.className = "conv-item-top";

      const recipient = document.createElement("span");
      recipient.className = "conv-recipient";
      recipient.textContent = conv.recipient;

      const time = document.createElement("span");
      time.className = "conv-time";
      time.textContent = formatRailTime(conv.updated_at);

      top.append(recipient, time);

      const preview = document.createElement("div");
      preview.className = "conv-preview";
      if (conv.preview) {
        preview.textContent = conv.preview;
      } else {
        preview.classList.add("is-empty");
        preview.textContent = "Chưa có tin nhắn";
      }

      btn.append(top, preview);
      btn.addEventListener("click", () => {
        openConversation(conv.id);
      });

      li.appendChild(btn);
      fragment.appendChild(li);
    }

    els.conversationList.replaceChildren(fragment);
  }

  async function loadConversations({ initial = false } = {}) {
    if (state.isPollingList && !initial) {
      return;
    }
    if (state.listAbort) {
      state.listAbort.abort();
    }
    const controller = new AbortController();
    state.listAbort = controller;
    state.isPollingList = true;

    try {
      const data = await apiRequest(conversationsUrl, { signal: controller.signal });
      state.conversations = Array.isArray(data.conversations) ? data.conversations : [];
      sortConversationsInPlace();
      state.isLoadingList = false;
      setAlert(els.railError, "");
      renderConversationRail();

      if (state.activeConversationId !== null) {
        const current = state.conversations.find((c) => c.id === state.activeConversationId);
        if (current) {
          els.activeRecipient.textContent = current.recipient;
        }
      }
    } catch (err) {
      if (err.name === "AbortError") {
        return;
      }
      state.isLoadingList = false;
      els.railLoading.hidden = true;
      if (state.conversations.length === 0 || initial) {
        setAlert(els.railError, err.message);
      }
    } finally {
      if (state.listAbort === controller) {
        state.listAbort = null;
      }
      state.isPollingList = false;
    }
  }

  function isNearBottom() {
    const el = els.messageScroll;
    return el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }

  function scrollToBottom() {
    els.messageScroll.scrollTop = els.messageScroll.scrollHeight;
    els.newMessagesBtn.hidden = true;
  }

  function createAttachmentNode(att) {
    if (att.kind === "image" && att.preview_url) {
      const card = document.createElement("div");
      card.className = "att-image-card";

      const trigger = document.createElement("button");
      trigger.type = "button";
      trigger.className = "att-image-trigger";
      trigger.setAttribute("aria-label", `Xem ảnh ${att.name}`);

      const img = document.createElement("img");
      img.className = "att-image-preview";
      img.src = att.preview_url;
      img.alt = att.name;
      img.loading = "lazy";
      trigger.appendChild(img);

      trigger.addEventListener("click", () => {
        openLightbox(att, trigger);
      });

      const caption = document.createElement("div");
      caption.className = "att-image-caption";

      const info = document.createElement("div");
      info.className = "att-info";

      const name = document.createElement("span");
      name.className = "att-name";
      name.textContent = att.name;
      name.title = att.name;

      const size = document.createElement("span");
      size.className = "att-size";
      size.textContent = formatBytes(att.size);

      info.append(name, size);

      const dl = document.createElement("a");
      dl.className = "att-download-link";
      dl.href = att.url;
      dl.setAttribute("download", att.name);
      dl.textContent = "Tải về";

      caption.append(info, dl);
      card.append(trigger, caption);
      return card;
    }

    const doc = document.createElement("div");
    doc.className = "att-doc-card";

    const ext = getExtension(att.name || "").toUpperCase() || "TỆP";
    const badge = document.createElement("span");
    badge.className = "att-ext-badge";
    badge.textContent = ext;

    const info = document.createElement("div");
    info.className = "att-info";

    const name = document.createElement("span");
    name.className = "att-name";
    name.textContent = att.name;
    name.title = att.name;

    const size = document.createElement("span");
    size.className = "att-size";
    size.textContent = formatBytes(att.size);

    info.append(name, size);

    const dl = document.createElement("a");
    dl.className = "att-download-link";
    dl.href = att.url;
    dl.setAttribute("download", att.name);
    dl.textContent = "Tải về";

    doc.append(badge, info, dl);
    return doc;
  }

  function createMessageNode(msg) {
    const date = parseDate(msg.created_at);
    const dayKey = getDayKey(date);

    const row = document.createElement("article");
    row.className = `msg-row ${msg.is_mine ? "is-mine" : "is-theirs"}`;
    row.dataset.messageId = String(msg.id);
    row.dataset.dayKey = dayKey;
    row.dataset.dateLabel = formatSeparatorLabel(dayKey, date);

    const card = document.createElement("div");
    card.className = "msg-card";

    if (msg.body) {
      const p = document.createElement("p");
      p.className = "msg-body";
      p.textContent = msg.body;
      card.appendChild(p);
    }

    if (Array.isArray(msg.attachments) && msg.attachments.length > 0) {
      const attWrap = document.createElement("div");
      attWrap.className = "msg-attachments";
      for (const att of msg.attachments) {
        attWrap.appendChild(createAttachmentNode(att));
      }
      card.appendChild(attWrap);
    }

    const meta = document.createElement("div");
    meta.className = "msg-meta";

    const timeEl = document.createElement("time");
    timeEl.dateTime = msg.created_at;
    timeEl.title = fullDateTimeFormatter.format(date);
    timeEl.textContent = timeFormatter.format(date);

    meta.appendChild(timeEl);
    row.append(card, meta);
    return row;
  }

  function createDateSeparatorNode(dayKey, label) {
    const sep = document.createElement("div");
    sep.className = "date-separator";
    sep.setAttribute("role", "separator");
    sep.dataset.dayKey = dayKey;

    const span = document.createElement("span");
    span.className = "date-separator-label";
    span.textContent = label;

    sep.appendChild(span);
    return sep;
  }

  function syncDateSeparators() {
    for (const oldSep of Array.from(els.messageList.querySelectorAll(".date-separator"))) {
      oldSep.remove();
    }
    const rows = Array.from(els.messageList.querySelectorAll(".msg-row"));
    let prevDayKey = null;
    for (const row of rows) {
      const dayKey = row.dataset.dayKey;
      if (dayKey && dayKey !== prevDayKey) {
        els.messageList.insertBefore(
          createDateSeparatorNode(dayKey, row.dataset.dateLabel || dayKey),
          row
        );
        prevDayKey = dayKey;
      }
    }
  }

  function mergeMessages(incoming) {
    if (!Array.isArray(incoming) || incoming.length === 0) {
      return 0;
    }
    const added = [];
    for (const msg of incoming) {
      if (!state.messageIds.has(msg.id)) {
        state.messageIds.add(msg.id);
        state.messages.push(msg);
        added.push(msg);
      }
    }
    if (added.length === 0) {
      return 0;
    }

    state.messages.sort((a, b) => a.id - b.id);
    added.sort((a, b) => a.id - b.id);

    for (const msg of added) {
      const node = createMessageNode(msg);
      const existingRows = els.messageList.querySelectorAll(".msg-row");
      let inserted = false;
      for (const existing of existingRows) {
        if (Number(existing.dataset.messageId) > msg.id) {
          els.messageList.insertBefore(node, existing);
          inserted = true;
          break;
        }
      }
      if (!inserted) {
        els.messageList.appendChild(node);
      }
    }

    syncDateSeparators();
    els.emptyMessagesState.hidden = state.messages.length > 0;
    return added.length;
  }

  function updateThreadChrome() {
    const hasActive = state.activeConversationId !== null;
    els.emptyThreadState.hidden = hasActive;
    els.activeThread.hidden = !hasActive;
    els.loadOlderWrap.hidden = !state.hasMoreOlder || state.isLoadingThread;
    els.loadOlderBtn.disabled = state.isLoadingOlder;
    els.loadOlderBtn.textContent = state.isLoadingOlder
      ? "Đang tải tin nhắn cũ..."
      : "Tải tin nhắn cũ hơn";
  }

  async function openConversation(conversationId) {
    const conv = state.conversations.find((item) => item.id === conversationId);
    const sameConversation = state.activeConversationId === conversationId;

    app.dataset.mobileView = "thread";

    if (sameConversation && !state.isLoadingThread && state.messages.length > 0) {
      renderConversationRail();
      return;
    }

    if (state.threadAbort) {
      state.threadAbort.abort();
    }
    if (state.olderAbort) {
      state.olderAbort.abort();
    }
    if (state.pollAbort) {
      state.pollAbort.abort();
    }

    state.threadToken += 1;
    const token = state.threadToken;
    state.activeConversationId = conversationId;
    state.messages = [];
    state.messageIds.clear();
    state.hasMoreOlder = false;
    state.isLoadingThread = true;
    state.isLoadingOlder = false;
    state.isPollingThread = false;

    const controller = new AbortController();
    state.threadAbort = controller;

    els.activeRecipient.textContent = conv ? conv.recipient : "";
    els.messageList.replaceChildren();
    els.emptyMessagesState.hidden = true;
    els.threadLoading.hidden = false;
    els.newMessagesBtn.hidden = true;
    setAlert(els.threadBanner, "");
    setAlert(els.composerError, "");
    updateThreadChrome();
    renderConversationRail();

    try {
      const data = await apiRequest(messagesUrl(conversationId), { signal: controller.signal });
      if (token !== state.threadToken || state.activeConversationId !== conversationId) {
        return;
      }
      state.isLoadingThread = false;
      els.threadLoading.hidden = true;
      state.hasMoreOlder = Boolean(data.has_more);
      mergeMessages(data.messages || []);
      els.emptyMessagesState.hidden = state.messages.length > 0;
      updateThreadChrome();
      scrollToBottom();
    } catch (err) {
      if (err.name === "AbortError") {
        return;
      }
      if (token !== state.threadToken || state.activeConversationId !== conversationId) {
        return;
      }
      state.isLoadingThread = false;
      els.threadLoading.hidden = true;
      setAlert(els.threadBanner, err.message);
      updateThreadChrome();
    } finally {
      if (state.threadAbort === controller) {
        state.threadAbort = null;
      }
    }
  }

  async function loadOlderMessages() {
    if (
      state.activeConversationId === null ||
      state.isLoadingThread ||
      state.isLoadingOlder ||
      !state.hasMoreOlder ||
      state.messages.length === 0
    ) {
      return;
    }

    if (state.olderAbort) {
      state.olderAbort.abort();
    }
    const controller = new AbortController();
    state.olderAbort = controller;

    const convId = state.activeConversationId;
    const token = state.threadToken;
    const oldestId = state.messages[0].id;

    state.isLoadingOlder = true;
    setAlert(els.threadBanner, "");
    updateThreadChrome();

    try {
      const url = `${messagesUrl(convId)}?before=${encodeURIComponent(String(oldestId))}`;
      const data = await apiRequest(url, { signal: controller.signal });
      if (token !== state.threadToken || state.activeConversationId !== convId) {
        return;
      }

      const prevScrollHeight = els.messageScroll.scrollHeight;
      const prevScrollTop = els.messageScroll.scrollTop;

      state.hasMoreOlder = Boolean(data.has_more);
      mergeMessages(data.messages || []);

      els.messageScroll.scrollTop =
        els.messageScroll.scrollHeight - prevScrollHeight + prevScrollTop;
    } catch (err) {
      if (err.name === "AbortError") {
        return;
      }
      if (token === state.threadToken && state.activeConversationId === convId) {
        setAlert(els.threadBanner, err.message);
      }
    } finally {
      if (state.olderAbort === controller) {
        state.olderAbort = null;
      }
      if (token === state.threadToken && state.activeConversationId === convId) {
        state.isLoadingOlder = false;
        updateThreadChrome();
      }
    }
  }

  async function pollActiveThread() {
    if (
      state.activeConversationId === null ||
      state.isLoadingThread ||
      state.isPollingThread
    ) {
      return;
    }

    const convId = state.activeConversationId;
    const token = state.threadToken;
    const controller = new AbortController();
    state.pollAbort = controller;
    state.isPollingThread = true;

    try {
      let totalAdded = 0;
      const wasNearBottom = isNearBottom();

      for (let page = 0; page < 5; page += 1) {
        const newestId =
          state.messages.length > 0 ? state.messages[state.messages.length - 1].id : null;
        const url =
          newestId !== null
            ? `${messagesUrl(convId)}?after=${encodeURIComponent(String(newestId))}`
            : messagesUrl(convId);

        const data = await apiRequest(url, { signal: controller.signal });
        if (token !== state.threadToken || state.activeConversationId !== convId) {
          return;
        }

        const batch = Array.isArray(data.messages) ? data.messages : [];
        if (newestId === null) {
          state.hasMoreOlder = Boolean(data.has_more);
          updateThreadChrome();
        }

        const addedCount = mergeMessages(batch);
        totalAdded += addedCount;

        if (newestId === null || !data.has_more || batch.length === 0) {
          break;
        }
      }

      if (totalAdded > 0) {
        if (wasNearBottom) {
          scrollToBottom();
        } else {
          els.newMessagesBtn.hidden = false;
        }
      }
    } catch (err) {
      if (err.name !== "AbortError") {
        // Silent retry on next poll tick so transient glitches don't disrupt reading.
      }
    } finally {
      if (state.pollAbort === controller) {
        state.pollAbort = null;
      }
      state.isPollingThread = false;
    }
  }

  function runPollCycle() {
    if (document.hidden) {
      return;
    }
    loadConversations();
    pollActiveThread();
  }

  function startPolling() {
    if (state.pollTimer !== null) {
      window.clearInterval(state.pollTimer);
    }
    state.pollTimer = window.setInterval(runPollCycle, POLL_INTERVAL_MS);
  }

  function updateCharCounter() {
    const len = els.messageBody.value.length;
    els.charCounter.textContent = `${len.toLocaleString("vi-VN")} / 4.000`;
    els.charCounter.classList.toggle("is-warn", len >= 3600);
  }

  function autoResizeTextarea() {
    els.messageBody.style.height = "auto";
    const nextHeight = Math.min(els.messageBody.scrollHeight, 160);
    els.messageBody.style.height = `${Math.max(42, nextHeight)}px`;
  }

  function renderPendingFiles() {
    if (state.pendingFiles.length === 0) {
      els.pendingAttachments.hidden = true;
      els.pendingSummary.textContent = "";
      els.pendingChipList.replaceChildren();
      return;
    }

    const totalBytes = state.pendingFiles.reduce((sum, item) => sum + item.file.size, 0);
    els.pendingSummary.textContent = `${state.pendingFiles.length} / ${MAX_FILES} tệp đã chọn · ${formatBytes(totalBytes)} / 25 MiB`;

    const fragment = document.createDocumentFragment();
    state.pendingFiles.forEach((item, index) => {
      const chip = document.createElement("div");
      chip.className = "pending-chip";

      const name = document.createElement("span");
      name.className = "pending-chip-name";
      name.textContent = item.file.name;
      name.title = item.file.name;

      const size = document.createElement("span");
      size.className = "pending-chip-size";
      size.textContent = formatBytes(item.file.size);

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "pending-chip-remove";
      removeBtn.setAttribute("aria-label", `Gỡ tệp ${item.file.name}`);
      removeBtn.textContent = "×";
      removeBtn.disabled = state.isSending;
      removeBtn.addEventListener("click", () => {
        state.pendingFiles.splice(index, 1);
        setAlert(els.composerError, "");
        renderPendingFiles();
        els.attachBtn.focus();
      });

      chip.append(name, size, removeBtn);
      fragment.appendChild(chip);
    });

    els.pendingChipList.replaceChildren(fragment);
    els.pendingAttachments.hidden = false;
  }

  function addSelectedFiles(fileList) {
    if (!fileList || fileList.length === 0) {
      return;
    }
    setAlert(els.composerError, "");
    const errors = [];

    for (const file of Array.from(fileList)) {
      if (state.pendingFiles.length >= MAX_FILES) {
        errors.push("Mỗi tin nhắn chỉ được đính kèm tối đa 5 tệp.");
        break;
      }

      const ext = getExtension(file.name);
      if (!IMAGE_EXTENSIONS.has(ext) && !DOCUMENT_EXTENSIONS.has(ext)) {
        errors.push(`"${file.name}" không thuộc định dạng hỗ trợ (PNG, JPEG, WebP, GIF, PDF, TXT, CSV, DOCX, XLSX, PPTX).`);
        continue;
      }

      if (file.size <= 0) {
        errors.push(`"${file.name}" đang trống và không thể gửi.`);
        continue;
      }

      if (file.size > MAX_FILE_BYTES) {
        errors.push(`"${file.name}" vượt quá giới hạn 10 MiB mỗi tệp.`);
        continue;
      }

      const currentBytes = state.pendingFiles.reduce((sum, item) => sum + item.file.size, 0);
      if (currentBytes + file.size > MAX_TOTAL_BYTES) {
        errors.push("Tổng dung lượng tệp đính kèm tối đa 25 MiB.");
        break;
      }

      state.pendingFileCounter += 1;
      state.pendingFiles.push({
        id: `f-${state.pendingFileCounter}`,
        file,
      });
    }

    renderPendingFiles();
    if (errors.length > 0) {
      setAlert(els.composerError, errors[0]);
    }
  }

  async function handleStartConversation(event) {
    event.preventDefault();
    const recipient = els.recipientInput.value.trim();
    if (!recipient) {
      setAlert(els.newConversationError, "Vui lòng nhập địa chỉ email người nhận.");
      els.recipientInput.focus();
      return;
    }

    setAlert(els.newConversationError, "");
    els.startChatBtn.disabled = true;
    els.startChatBtn.textContent = "Đang mở...";

    try {
      const data = await apiRequest(conversationsUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recipient }),
      });
      if (data && data.conversation) {
        els.recipientInput.value = "";
        upsertConversation(data.conversation);
        await openConversation(data.conversation.id);
        els.messageBody.focus();
      }
    } catch (err) {
      setAlert(els.newConversationError, err.message);
      els.recipientInput.focus();
    } finally {
      els.startChatBtn.disabled = false;
      els.startChatBtn.textContent = "Nhắn";
    }
  }

  async function handleSendMessage(event) {
    event.preventDefault();
    if (state.activeConversationId === null || state.isSending) {
      return;
    }

    const rawBody = els.messageBody.value;
    const trimmedBody = rawBody.trim();
    const filesToSend = state.pendingFiles.map((item) => item.file);

    if (!trimmedBody && filesToSend.length === 0) {
      setAlert(els.composerError, "Vui lòng nhập tin nhắn hoặc đính kèm tệp.");
      els.messageBody.focus();
      return;
    }

    if (trimmedBody.length > MAX_BODY_LENGTH || rawBody.length > MAX_BODY_LENGTH) {
      setAlert(els.composerError, "Tin nhắn có độ dài tối đa 4.000 ký tự.");
      els.messageBody.focus();
      return;
    }

    if (filesToSend.length > MAX_FILES) {
      setAlert(els.composerError, "Mỗi tin nhắn chỉ được đính kèm tối đa 5 tệp.");
      return;
    }

    let totalBytes = 0;
    for (const f of filesToSend) {
      if (f.size > MAX_FILE_BYTES) {
        setAlert(els.composerError, "Mỗi tệp đính kèm có dung lượng tối đa 10 MiB.");
        return;
      }
      totalBytes += f.size;
    }
    if (totalBytes > MAX_TOTAL_BYTES) {
      setAlert(els.composerError, "Tổng dung lượng tệp đính kèm tối đa 25 MiB.");
      return;
    }

    const targetConvId = state.activeConversationId;
    const targetToken = state.threadToken;
    const formData = new FormData();
    formData.append("body", trimmedBody);
    for (const f of filesToSend) {
      formData.append("files", f);
    }

    setAlert(els.composerError, "");
    state.isSending = true;
    els.sendBtn.disabled = true;
    els.attachBtn.disabled = true;
    els.sendBtn.textContent = "Đang gửi...";
    renderPendingFiles();

    try {
      const data = await apiRequest(messagesUrl(targetConvId), {
        method: "POST",
        body: formData,
      });

      const created = data && data.message;
      if (els.messageBody.value === rawBody) {
        els.messageBody.value = "";
        autoResizeTextarea();
        updateCharCounter();
      }
      state.pendingFiles = [];
      renderPendingFiles();

      if (created) {
        const conv = state.conversations.find((c) => c.id === targetConvId);
        if (conv) {
          conv.preview = (created.body || "Đã gửi tệp đính kèm").slice(0, 160);
          conv.updated_at = created.created_at;
          sortConversationsInPlace();
          renderConversationRail();
        } else {
          loadConversations();
        }

        if (state.activeConversationId === targetConvId && state.threadToken === targetToken) {
          mergeMessages([created]);
          scrollToBottom();
          els.messageBody.focus();
        }
      }
    } catch (err) {
      setAlert(els.composerError, err.message);
    } finally {
      state.isSending = false;
      els.sendBtn.disabled = false;
      els.attachBtn.disabled = false;
      els.sendBtn.textContent = "Gửi";
      renderPendingFiles();
    }
  }

  function openLightbox(att, triggerEl) {
    if (!els.lightbox || typeof els.lightbox.showModal !== "function") {
      window.open(att.url, "_blank", "noopener");
      return;
    }
    state.lightboxReturnFocus = triggerEl || document.activeElement;
    els.lightboxTitle.textContent = `${att.name} (${formatBytes(att.size)})`;
    els.lightboxImg.src = att.preview_url;
    els.lightboxImg.alt = att.name;
    els.lightboxDownload.href = att.url;
    els.lightboxDownload.setAttribute("download", att.name);
    els.lightbox.showModal();
  }

  function closeLightbox() {
    if (els.lightbox && els.lightbox.open) {
      els.lightbox.close();
    }
  }

  // Event bindings
  els.newConversationForm.addEventListener("submit", handleStartConversation);

  els.focusRecipientBtn.addEventListener("click", () => {
    app.dataset.mobileView = "list";
    els.recipientInput.focus();
  });

  els.backToListBtn.addEventListener("click", () => {
    app.dataset.mobileView = "list";
    const activeBtn = els.conversationList.querySelector(".conv-item.is-active");
    if (activeBtn) {
      activeBtn.focus();
    } else {
      els.recipientInput.focus();
    }
  });

  els.loadOlderBtn.addEventListener("click", loadOlderMessages);

  els.newMessagesBtn.addEventListener("click", scrollToBottom);

  els.messageScroll.addEventListener("scroll", () => {
    if (isNearBottom()) {
      els.newMessagesBtn.hidden = true;
    }
  });

  els.attachBtn.addEventListener("click", () => {
    els.fileInput.click();
  });

  els.fileInput.addEventListener("change", () => {
    addSelectedFiles(els.fileInput.files);
    els.fileInput.value = "";
  });

  els.messageBody.addEventListener("input", () => {
    updateCharCounter();
    autoResizeTextarea();
  });

  els.messageBody.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      els.composerForm.requestSubmit();
    }
  });

  els.composerForm.addEventListener("submit", handleSendMessage);

  if (els.lightbox) {
    els.lightboxClose.addEventListener("click", closeLightbox);
    els.lightbox.addEventListener("click", (event) => {
      if (event.target === els.lightbox) {
        closeLightbox();
      }
    });
    els.lightbox.addEventListener("close", () => {
      els.lightboxImg.removeAttribute("src");
      if (state.lightboxReturnFocus && typeof state.lightboxReturnFocus.focus === "function") {
        state.lightboxReturnFocus.focus();
      }
      state.lightboxReturnFocus = null;
    });
  }

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      runPollCycle();
    }
  });

  // Boot
  updateCharCounter();
  loadConversations({ initial: true });
  startPolling();
})();

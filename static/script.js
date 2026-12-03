(() => {
  const grid = document.querySelector("#notes-grid");
  const searchInput = document.querySelector("#search-input");
  const resultsLabel = document.querySelector("#results-label");
  const noteCount = document.querySelector("#note-count");
  const modal = document.querySelector("#note-modal");
  const form = document.querySelector("#note-form");
  const titleInput = document.querySelector("#note-title");
  const contentInput = document.querySelector("#note-content");
  const dialogTitle = document.querySelector("#dialog-title");
  const saveButton = document.querySelector("#save-button");
  const notice = document.querySelector("#notice");
  const formError = document.querySelector("#form-error");
  let editingNoteId = null;
  let searchTimer;
  let requestNumber = 0;
  let previousFocus = null;

  const escapeHtml = (value) => {
    const element = document.createElement("span");
    element.textContent = value;
    return element.innerHTML;
  };

  const formatDate = (value) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "Date unavailable";
    return new Intl.DateTimeFormat(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    }).format(date);
  };

  const showNotice = (message) => {
    notice.textContent = message;
    notice.hidden = false;
  };

  const clearNotice = () => {
    notice.textContent = "";
    notice.hidden = true;
  };

  const showFormError = (message) => {
    formError.textContent = message;
    formError.hidden = false;
  };

  const clearFormError = () => {
    formError.textContent = "";
    formError.hidden = true;
  };

  const request = async (url, options = {}) => {
    let response;
    try {
      response = await fetch(url, {
        ...options,
        headers: {
          ...(options.body ? { "Content-Type": "application/json" } : {}),
          ...options.headers,
        },
      });
    } catch {
      throw new Error("Could not connect to the app. Check that the server is running.");
    }

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.error || "Something went wrong. Please try again.");
    }
    return data;
  };

  const renderNotes = (notes) => {
    noteCount.textContent = String(notes.length);
    if (notes.length === 0) {
      const searching = searchInput.value.trim().length > 0;
      grid.innerHTML = `
        <div class="empty-state">
          <span class="empty-icon" aria-hidden="true">${searching ? "⌕" : "✳"}</span>
          <h2>${searching ? "No notes found" : "A fresh page."}</h2>
          <p>${searching ? "Try another search, or clear the search field." : "Your next great idea can start right here."}</p>
          ${searching ? "" : '<button class="primary-button" type="button" data-new-note>Write your first note <span aria-hidden="true">↗</span></button>'}
        </div>`;
      return;
    }

    grid.innerHTML = notes.map((note) => `
      <article class="note-card" data-note-id="${note.id}">
        <div class="card-topline">
          <span class="note-type"><span aria-hidden="true">✳</span> NOTE</span>
          <div class="card-actions">
            <button class="icon-button edit-note" type="button" data-action="edit" aria-label="Edit ${escapeHtml(note.title)}">
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m14 5 5 5M4 20l4.3-.9L19 8.4a2.1 2.1 0 0 0-3-3L5.3 16.1 4 20Z" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </button>
            <button class="icon-button delete-note" type="button" data-action="delete" aria-label="Delete ${escapeHtml(note.title)}">
              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4.5 7h15m-13.5 0 .8 13h10.4L18 7M9 7V4.5h6V7m-5 3.5v6m4-6v6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </button>
          </div>
        </div>
        <button class="note-open" type="button" data-action="edit">
          <h2>${escapeHtml(note.title)}</h2>
          <p>${escapeHtml(note.content)}</p>
        </button>
        <div class="card-footer"><span class="date-dot" aria-hidden="true"></span>${formatDate(note.created_at)}</div>
      </article>
    `).join("");
  };

  const loadNotes = async () => {
    const currentRequest = ++requestNumber;
    clearNotice();
    resultsLabel.textContent = "Loading your notes...";
    try {
      const params = new URLSearchParams();
      const query = searchInput.value.trim();
      if (query) params.set("q", query);
      const data = await request(`/api/notes?${params.toString()}`);
      if (currentRequest !== requestNumber) return;
      renderNotes(data.notes);
      const count = data.count;
      resultsLabel.textContent = query
        ? `${count} ${count === 1 ? "match" : "matches"}`
        : `${count} ${count === 1 ? "note" : "notes"}`;
    } catch (error) {
      if (currentRequest !== requestNumber) return;
      resultsLabel.textContent = "Unable to load notes";
      showNotice(error.message);
    }
  };

  const openDialog = (note = null) => {
    previousFocus = document.activeElement;
    clearFormError();
    editingNoteId = note ? note.id : null;
    dialogTitle.innerHTML = note ? "Make it yours<span class=\"heading-period\">.</span>" : "A new thought<span class=\"heading-period\">.</span>";
    titleInput.value = note ? note.title : "";
    contentInput.value = note ? note.content : "";
    saveButton.innerHTML = note ? 'Save changes <span aria-hidden="true">↗</span>' : 'Save note <span aria-hidden="true">↗</span>';
    modal.hidden = false;
    document.body.classList.add("dialog-open");
    window.requestAnimationFrame(() => titleInput.focus());
  };

  const closeDialog = () => {
    modal.hidden = true;
    document.body.classList.remove("dialog-open");
    form.reset();
    clearFormError();
    editingNoteId = null;
    if (previousFocus instanceof HTMLElement) previousFocus.focus();
  };

  const saveNote = async (event) => {
    event.preventDefault();
    clearNotice();
    const title = titleInput.value.trim();
    const content = contentInput.value;
    if (!title || !content.trim()) {
      showFormError("Please add both a title and some note content.");
      return;
    }

    clearFormError();
    saveButton.disabled = true;
    saveButton.textContent = "Saving...";
    try {
      await request(editingNoteId ? `/api/notes/${editingNoteId}` : "/api/notes", {
        method: editingNoteId ? "PUT" : "POST",
        body: JSON.stringify({ title, content }),
      });
      closeDialog();
      await loadNotes();
    } catch (error) {
      showFormError(error.message);
    } finally {
      saveButton.disabled = false;
      saveButton.innerHTML = editingNoteId ? 'Save changes <span aria-hidden="true">↗</span>' : 'Save note <span aria-hidden="true">↗</span>';
    }
  };

  const editNote = async (noteId) => {
    try {
      const data = await request(`/api/notes/${noteId}`);
      openDialog(data.note);
    } catch (error) {
      showNotice(error.message);
    }
  };

  const deleteNote = async (noteId) => {
    try {
      await request(`/api/notes/${noteId}`, { method: "DELETE" });
      await loadNotes();
    } catch (error) {
      showNotice(error.message);
    }
  };

  document.querySelectorAll("[data-new-note]").forEach((button) => {
    button.addEventListener("click", () => openDialog());
  });
  document.querySelector("#new-note-button").addEventListener("click", () => openDialog());
  document.querySelectorAll(".close-dialog").forEach((button) => {
    button.addEventListener("click", closeDialog);
  });
  modal.addEventListener("click", (event) => {
    if (event.target === modal) closeDialog();
  });
  form.addEventListener("submit", saveNote);
  searchInput.addEventListener("input", () => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(loadNotes, 180);
  });
  grid.addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const card = button.closest("[data-note-id]");
    if (!card) return;
    if (button.dataset.action === "edit") editNote(card.dataset.noteId);
    if (button.dataset.action === "delete") {
      const noteTitle = card.querySelector("h2").textContent;
      if (window.confirm(`Delete “${noteTitle}”? This cannot be undone.`)) {
        deleteNote(card.dataset.noteId);
      }
    }
  });
  document.addEventListener("keydown", (event) => {
    const isMac = navigator.platform.toUpperCase().includes("MAC");
    if ((isMac ? event.metaKey : event.ctrlKey) && event.key.toLowerCase() === "n") {
      event.preventDefault();
      openDialog();
    }
    if (event.key === "/" && !["INPUT", "TEXTAREA"].includes(document.activeElement.tagName) && modal.hidden) {
      event.preventDefault();
      searchInput.focus();
    }
    if (event.key === "Escape" && !modal.hidden) closeDialog();
  });
  document.querySelector(".search-box kbd").addEventListener("click", () => searchInput.focus());

  loadNotes();
})();

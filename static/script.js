const imageInput = document.getElementById("imageInput");
const dropZone = document.getElementById("dropZone");
const previewWrap = document.getElementById("previewWrap");
const imagePreview = document.getElementById("imagePreview");
const fileName = document.getElementById("fileName");
const fileSize = document.getElementById("fileSize");
const analyzeButton = document.getElementById("analyzeButton");
const uploadMessage = document.getElementById("uploadMessage");
const outputContent = document.getElementById("outputContent");
const outputTitle = document.getElementById("outputTitle");
const outputKicker = document.getElementById("outputKicker");
const toast = document.getElementById("toast");

let selectedFile = null;
let currentMode = null;
let latestResult = null;
let previewUrl = null;
let isLoadingNotes = false;
let historyCache = [];

const modeNames = {
    notes: "Detailed Notes",
    explore: "Explore",
    points: "Short Points"
};

const modeKickers = {
    notes: "STEP-BY-STEP EXPLANATION",
    explore: "FURTHER READING & RESOURCES",
    points: "QUICK REVISION SUMMARY"
};

function showToast(message) {
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("show");

    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
        toast.classList.remove("show");
    }, 2600);
}

function setFile(file) {
    if (!file) return;

    const allowed = ["image/png", "image/jpeg", "image/webp"];
    if (!allowed.includes(file.type)) {
        showToast("Please select a PNG, JPG or WEBP image.");
        return;
    }

    if (file.size > 10 * 1024 * 1024) {
        showToast("Image must be smaller than 10 MB.");
        return;
    }

    if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
    }

    selectedFile = file;
    previewUrl = URL.createObjectURL(file);

    imagePreview.src = previewUrl;
    fileName.textContent = file.name;
    fileSize.textContent = `${(file.size / 1024).toFixed(0)} KB`;

    previewWrap.hidden = false;
    uploadMessage.textContent = "Image ready to analyze.";
    analyzeButton.disabled = false;
}
imageInput.addEventListener("change", function (e) {
    const file = e.target.files[0];

    if (file) {
        setFile(file);
    }
});

const removeImageBtn = document.getElementById("removeImage");
if (removeImageBtn) {
    removeImageBtn.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();

        if (previewUrl) {
            URL.revokeObjectURL(previewUrl);
            previewUrl = null;
        }

        selectedFile = null;
        latestResult = null;
        isLoadingNotes = false;
        imageInput.value = "";
        imagePreview.src = "";

        previewWrap.hidden = true;
        analyzeButton.disabled = true;
        uploadMessage.textContent = "Choose an image to get started.";
    });
}

["dragenter", "dragover"].forEach(function (name) {
    dropZone.addEventListener(name, function (e) {
        e.preventDefault();
        dropZone.classList.add("dragover");
    });
});

["dragleave", "drop"].forEach(function (name) {
    dropZone.addEventListener(name, function (e) {
        e.preventDefault();
        dropZone.classList.remove("dragover");
    });
});

dropZone.addEventListener("drop", function (e) {
    setFile(e.dataTransfer.files[0]);
});

document.querySelectorAll(".mode-card").forEach(function (card) {
    card.addEventListener("click", function () {
        document.querySelectorAll(".mode-card").forEach(function (c) {
            c.classList.remove("selected");
        });

        card.classList.add("selected");
        currentMode = card.dataset.mode;

        if (outputTitle && modeNames[currentMode]) {
            outputTitle.textContent = modeNames[currentMode];
        }
        if (outputKicker && modeKickers[currentMode]) {
            outputKicker.textContent = modeKickers[currentMode];
        }

        if (latestResult) {
            renderResult();
        } else if (outputContent) {
            outputContent.innerHTML = `
                <p class="result-note">
                    Upload an image and click <strong>Analyze image</strong> to view <strong>${escapeHtml(modeNames[currentMode] || "results")}</strong>.
                </p>
            `;
        }
    });
});

function isSafeUrl(url) {
    return /^https?:\/\//i.test(String(url || "").trim());
}

function renderResult() {
    if (!latestResult || !outputContent) return;

    if (currentMode === "notes") {
        const paragraphs = latestResult.notes || [];

        if (paragraphs.length) {
            outputContent.innerHTML = `<div class="result-paragraphs">${paragraphs.map(para => `<p class="result-paragraph">${escapeHtml(para)}</p>`).join("")}</div>`;
        } else if (isLoadingNotes) {
            outputContent.innerHTML = `<p class="result-note">Generating 6–7 detailed paragraphs...</p>`;
        } else {
            outputContent.innerHTML = `<p class="result-note">No detailed paragraphs returned for this image.</p>`;
        }
    } else if (currentMode === "points") {
        const items = latestResult.points || [];

        outputContent.innerHTML = items.length
            ? `<ul class="result-list">${items.map(item => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`
            : `<p class="result-note">No short points returned for this image.</p>`;
    } else if (currentMode === "explore") {
        const links = (latestResult.links || []).filter(link => isSafeUrl(link.url));
        const topicBadge = latestResult.topic
            ? `<p class="result-note">Topic: <strong>${escapeHtml(latestResult.topic)}</strong></p>`
            : "";

        outputContent.innerHTML = `
            ${topicBadge}
            <div class="result-links">
                ${links.map(link => `
                    <a href="${escapeHtml(link.url.trim())}"
                       target="_blank"
                       rel="noopener noreferrer">
                        ${escapeHtml(link.title)} ↗
                    </a>
                `).join("")}
            </div>
        `;
    }
}

async function readJsonResponse(response) {
    const text = await response.text();

    try {
        return JSON.parse(text);
    } catch {
        throw new Error(
            `Server error (${response.status}). Please try again later.`
        );
    }
}

function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    }[char]));
}

analyzeButton.addEventListener("click", async function () {
    if (!selectedFile) return;

    const formData = new FormData();
    formData.append("image", selectedFile);

    analyzeButton.disabled = true;
    analyzeButton.innerHTML = "Analyzing... <span>◌</span>";
    uploadMessage.textContent = "Generating quick points and links...";
    isLoadingNotes = true;

    try {
        const response = await fetch("/api/analyze", {
            method: "POST",
            body: formData
        });

        const data = await readJsonResponse(response);

        if (!response.ok || data.error) {
            throw new Error(data.error || "Analysis failed.");
        }

        latestResult = {
            ...data,
            notes: []
        };

        currentMode = "points";
        document.querySelectorAll(".mode-card").forEach(c => c.classList.remove("selected"));
        const pointsCard = document.querySelector('.mode-card[data-mode="points"]');
        if (pointsCard) pointsCard.classList.add("selected");
        if (outputTitle) outputTitle.textContent = modeNames.points;
        if (outputKicker) outputKicker.textContent = modeKickers.points;

        renderResult();
        await syncHistoryEntry(latestResult);

        uploadMessage.textContent = "Short points & links ready! Loading detailed paragraphs...";
        showToast("Short points and links are ready.");

        document.getElementById("results")?.scrollIntoView({
            behavior: "smooth",
            block: "start"
        });

        const descFormData = new FormData();
        descFormData.append("image", selectedFile);

        const descResponse = await fetch("/api/description", {
            method: "POST",
            body: descFormData
        });
        const descData = await readJsonResponse(descResponse);

        isLoadingNotes = false;

        if (descResponse.ok && Array.isArray(descData.notes)) {
            latestResult.notes = descData.notes;
            await syncHistoryEntry(latestResult);
            uploadMessage.textContent = "All ready! Switch between Short Points, Detailed Notes, and Explore.";
            if (currentMode === "notes") {
                renderResult();
            }
        } else {
            uploadMessage.textContent = "Short points & links ready (detailed paragraphs could not load).";
            if (currentMode === "notes") {
                renderResult();
            }
        }
    } catch (error) {
        isLoadingNotes = false;
        showToast(error.message);
        uploadMessage.textContent = error.message || "Analysis failed. Please try again.";
    } finally {
        analyzeButton.disabled = !selectedFile;
        analyzeButton.innerHTML = "Analyze image <span>→</span>";
    }
});

document.querySelectorAll("[data-scroll]").forEach(function (button) {
    button.addEventListener("click", function () {
        const target = document.getElementById(button.dataset.scroll);
        if (target) {
            target.scrollIntoView({
                behavior: "smooth"
            });
        }
    });
});

// PROFILE SETTINGS

const PROFILE_KEY = "studyai_profile_json_v1";
const HISTORY_KEY = "studyai_history_v1";
const DEFAULT_AVATAR = "/static/profiles/profile1.jpeg";
const PRESET_PHOTOS = Array.from({ length: 9 }, (_, i) => `/static/profiles/profile${i + 1}.jpeg`);

const settingsModal = document.getElementById("settingsModal");
const openSettingsBtn = document.getElementById("openSettingsBtn");
const closeSettingsBtn = document.getElementById("closeSettingsBtn");
const presetPhotoGrid = document.getElementById("presetPhotoGrid");
const settingsAvatarPreview = document.getElementById("settingsAvatarPreview");
const customProfileInput = document.getElementById("customProfileInput");
const profileSettingsForm = document.getElementById("profileSettingsForm");
const profNameInput = document.getElementById("profName");
const sidebarAvatarEl = document.getElementById("sidebarAvatar");
const sidebarProfileNameEl = document.getElementById("sidebarProfileName");
const historyListEl = document.getElementById("historyList");
const clearHistoryBtn = document.getElementById("clearHistoryBtn");

function loadProfile() {
    try {
        const saved = JSON.parse(localStorage.getItem(PROFILE_KEY) || "{}");
        return {
            name: typeof saved.name === "string" && saved.name.trim() ? saved.name.trim() : "User",
            picture: typeof saved.picture === "string" && saved.picture.trim() ? saved.picture.trim() : DEFAULT_AVATAR
        };
    } catch {
        return {
            name: "User",
            picture: DEFAULT_AVATAR
        };
    }
}

let profileData = loadProfile();

function applyProfileUI() {
    const pic = profileData.picture || DEFAULT_AVATAR;
    const name = profileData.name || "User";

    if (sidebarAvatarEl) {
        sidebarAvatarEl.innerHTML = `<img src="${escapeHtml(pic)}" alt="${escapeHtml(name)}">`;
    }
    if (sidebarProfileNameEl) {
        sidebarProfileNameEl.textContent = name;
    }
    if (settingsAvatarPreview) {
        settingsAvatarPreview.src = pic;
    }
    if (profNameInput) {
        profNameInput.value = name;
    }
    renderPresetPhotos();
}

function renderPresetPhotos() {
    if (!presetPhotoGrid) return;
    presetPhotoGrid.innerHTML = PRESET_PHOTOS.map((src, idx) => {
        const activeClass = profileData.picture === src ? "active" : "";
        return `
            <button type="button" class="preset-photo-btn ${activeClass}" data-photo="${src}" title="Profile ${idx + 1}">
                <img src="${src}" alt="Profile ${idx + 1}" onerror="this.style.opacity='0.35';">
            </button>
        `;
    }).join("");

    presetPhotoGrid.querySelectorAll(".preset-photo-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            profileData.picture = btn.dataset.photo;
            if (settingsAvatarPreview) settingsAvatarPreview.src = profileData.picture;
            renderPresetPhotos();
        });
    });
}

if (customProfileInput) {
    customProfileInput.addEventListener("change", (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            profileData.picture = String(reader.result || DEFAULT_AVATAR);
            if (settingsAvatarPreview) settingsAvatarPreview.src = profileData.picture;
            renderPresetPhotos();
        };
        reader.readAsDataURL(file);
    });
}

if (profileSettingsForm) {
    profileSettingsForm.addEventListener("submit", (e) => {
        e.preventDefault();
        profileData = {
            name: (profNameInput?.value || "").trim() || "User",
            picture: profileData.picture || DEFAULT_AVATAR
        };

        const jsonString = JSON.stringify(profileData, null, 2);
        localStorage.setItem(PROFILE_KEY, jsonString);
        applyProfileUI();

        const blob = new Blob([jsonString], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "studyai-profile.json";
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);

        showToast("Saved JSON & updated profile.");
        if (settingsModal) settingsModal.hidden = true;
    });
}

// HISTORY (SERVER DATABASE + LOCAL BACKUP)

function readLocalHistory() {
    try {
        return JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
    } catch {
        return [];
    }
}

function writeLocalHistory(items) {
    try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, 50)));
    } catch {
        // Ignore storage quota errors
    }
}

function normalizeHistoryItem(item, fallbackId) {
    return {
        id: item.id || fallbackId || Date.now(),
        time: item.time || new Date().toLocaleString(),
        topic: item.topic || "Study Topic",
        filename: item.filename || "Study image",
        points: Array.isArray(item.points) ? item.points : (item.result?.points || []),
        notes: Array.isArray(item.notes) ? item.notes : (item.result?.notes || []),
        links: Array.isArray(item.links) ? item.links : (item.result?.links || [])
    };
}

async function loadHistory() {
    try {
        const res = await fetch("/api/history");
        if (res.ok) {
            const serverItems = await res.json();
            if (Array.isArray(serverItems)) {
                historyCache = serverItems.map((item, idx) => normalizeHistoryItem(item, idx + 1));
                writeLocalHistory(historyCache);
                renderHistory();
                return;
            }
        }
    } catch {
        // Fallback to local history if offline
    }

    historyCache = readLocalHistory().map((item, idx) => normalizeHistoryItem(item, idx + 1));
    renderHistory();
}

async function syncHistoryEntry(resultObj) {
    if (!resultObj || !resultObj.topic) return;

    const payload = {
        id: resultObj.historyId || null,
        topic: resultObj.topic,
        filename: resultObj.filename || "Study image",
        points: resultObj.points || [],
        notes: resultObj.notes || [],
        links: resultObj.links || []
    };

    try {
        const res = await fetch("/api/history", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload)
        });

        if (res.ok) {
            const saved = await res.json();
            if (saved.id) {
                resultObj.historyId = saved.id;
            }
            await loadHistory();
            return;
        }
    } catch {
        // Fallback to local storage if server request fails
    }

    const localItem = normalizeHistoryItem({
        ...payload,
        id: resultObj.historyId || Date.now(),
        time: new Date().toLocaleString()
    });
    resultObj.historyId = localItem.id;

    const filtered = readLocalHistory().filter(x => String(x.id) !== String(localItem.id));
    const updated = [localItem, ...filtered].slice(0, 50);
    writeLocalHistory(updated);
    historyCache = updated;
    renderHistory();
}

async function deleteHistoryItem(entryId) {
    try {
        await fetch(`/api/history/${encodeURIComponent(entryId)}`, {
            method: "DELETE"
        });
    } catch {
        // Continue to update local cache
    }

    const updated = historyCache.filter(item => String(item.id) !== String(entryId));
    historyCache = updated;
    writeLocalHistory(updated);
    renderHistory();
    showToast("Removed from history.");
}

function renderHistory() {
    if (!historyListEl) return;

    if (!historyCache.length) {
        historyListEl.innerHTML = `<p class="result-note">No study history yet.</p>`;
        return;
    }

    historyListEl.innerHTML = historyCache.map(item => `
        <div class="history-item">
            <div class="history-meta">
                <strong>${escapeHtml(item.topic)}</strong>
                <small class="file-hint">${escapeHtml(item.filename)} · ${escapeHtml(item.time)}</small>
            </div>
            <div class="history-actions">
                <button type="button" class="history-open-btn" data-id="${escapeHtml(item.id)}">Open</button>
                <button type="button" class="history-delete-btn" data-delete-id="${escapeHtml(item.id)}" aria-label="Delete ${escapeHtml(item.topic)}">✕</button>
            </div>
        </div>
    `).join("");

    historyListEl.querySelectorAll(".history-open-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            const found = historyCache.find(x => String(x.id) === String(btn.dataset.id));
            if (!found) return;

            latestResult = {
                historyId: found.id,
                topic: found.topic,
                filename: found.filename,
                points: found.points || [],
                notes: found.notes || [],
                links: found.links || []
            };

            currentMode = currentMode && modeNames[currentMode] ? currentMode : "points";
            document.querySelectorAll(".mode-card").forEach(c => c.classList.remove("selected"));
            document.querySelector(`.mode-card[data-mode="${currentMode}"]`)?.classList.add("selected");

            if (outputTitle && modeNames[currentMode]) {
                outputTitle.textContent = modeNames[currentMode];
            }
            if (outputKicker && modeKickers[currentMode]) {
                outputKicker.textContent = modeKickers[currentMode];
            }

            renderResult();
            document.getElementById("results")?.scrollIntoView({ behavior: "smooth", block: "start" });
            showToast(`Opened "${found.topic}"`);
        });
    });

    historyListEl.querySelectorAll(".history-delete-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            deleteHistoryItem(btn.dataset.deleteId);
        });
    });
}
if (clearHistoryBtn) {
    clearHistoryBtn.addEventListener("click", async () => {
        try {
            await fetch("/api/history", { method: "DELETE" });
        } catch (error) {
            console.log("Could not clear server history.");
        }

        historyCache = [];
        localStorage.removeItem(HISTORY_KEY);
        renderHistory();
        showToast("History cleared.");
    });
}

// SETTINGS OPEN
if (openSettingsBtn && settingsModal) {
    openSettingsBtn.addEventListener("click", () => {
        settingsModal.hidden = false;
        applyProfileUI();
    });
}

// SETTINGS CLOSE
if (closeSettingsBtn && settingsModal) {
    closeSettingsBtn.addEventListener("click", () => {
        settingsModal.hidden = true;
    });
}

// CLOSE SETTINGS WHEN CLICKING OUTSIDE
if (settingsModal) {
    settingsModal.addEventListener("click", (event) => {
        if (event.target === settingsModal) {
            settingsModal.hidden = true;
        }
    });
}

// CLOSE SETTINGS WITH ESCAPE
document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && settingsModal) {
        settingsModal.hidden = true;
    }
});

// INITIALIZE PROFILE AND HISTORY
applyProfileUI();
loadHistory();
/* MOBILE SIDEBAR AND SWIPE NAVIGATION */

const menuToggle = document.getElementById("menuToggle");
const sidebar = document.querySelector(".sidebar");
const sidebarOverlay = document.getElementById("sidebarOverlay");

function openMobileSidebar() {
    if (window.innerWidth > 650) return;
    if (!sidebar || !sidebarOverlay) return;

    sidebar.classList.add("mobile-open");
    sidebarOverlay.classList.add("active");
    document.body.classList.add("sidebar-open");

    if (menuToggle) {
        menuToggle.setAttribute("aria-expanded", "true");
    }
}

function closeMobileSidebar() {
    if (sidebar) sidebar.classList.remove("mobile-open");
    if (sidebarOverlay) sidebarOverlay.classList.remove("active");

    document.body.classList.remove("sidebar-open");

    if (menuToggle) {
        menuToggle.setAttribute("aria-expanded", "false");
    }
}

if (menuToggle && sidebar && sidebarOverlay) {
    menuToggle.addEventListener("click", function (event) {
        event.preventDefault();

        if (sidebar.classList.contains("mobile-open")) {
            closeMobileSidebar();
        } else {
            openMobileSidebar();
        }
    });

    sidebarOverlay.addEventListener("click", closeMobileSidebar);

    document.querySelectorAll(".side-link").forEach(function (link) {
        link.addEventListener("click", function () {
            closeMobileSidebar();
        });
    });

    let touchStartX = 0;
    let touchStartY = 0;

    document.addEventListener("touchstart", function (event) {
        if (window.innerWidth > 650) return;

        touchStartX = event.touches[0].clientX;
        touchStartY = event.touches[0].clientY;
    }, { passive: true });

    document.addEventListener("touchend", function (event) {
        if (window.innerWidth > 650) return;

        const endX = event.changedTouches[0].clientX;
        const endY = event.changedTouches[0].clientY;

        const differenceX = endX - touchStartX;
        const differenceY = Math.abs(endY - touchStartY);

        if (differenceY > 80) return;

        const isOpen = sidebar.classList.contains("mobile-open");

        if (!isOpen && touchStartX < 35 && differenceX > 80) {
            openMobileSidebar();
        }

        if (isOpen && differenceX < -80) {
            closeMobileSidebar();
        }
    }, { passive: true });

} else {
    console.error(
        "Mobile menu elements missing:",
        {
            menuToggle: !!menuToggle,
            sidebar: !!sidebar,
            sidebarOverlay: !!sidebarOverlay
        }
    );
}

document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
        closeMobileSidebar();
    }
});

window.addEventListener("resize", function () {
    if (window.innerWidth > 650) {
        closeMobileSidebar();
    }
});

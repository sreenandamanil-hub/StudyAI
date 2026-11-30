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
const toast = document.getElementById("toast");

let selectedFile = null;
let currentMode = null;
let latestResult = null;
let previewUrl = null;
let isLoadingNotes = false;

const modeNames = {
    notes: "Detailed Notes",
    explore: "Explore",
    points: "Short Points"
};

function showToast(message) {
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("show");

    setTimeout(() => {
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

imageInput.addEventListener("change", function(e) {
    setFile(e.target.files[0]);
});

const removeImageBtn = document.getElementById("removeImage");
if (removeImageBtn) {
    removeImageBtn.addEventListener("click", function(e) {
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

["dragenter", "dragover"].forEach(function(name) {
    dropZone.addEventListener(name, function(e) {
        e.preventDefault();
        dropZone.classList.add("dragover");
    });
});

["dragleave", "drop"].forEach(function(name) {
    dropZone.addEventListener(name, function(e) {
        e.preventDefault();
        dropZone.classList.remove("dragover");
    });
});

dropZone.addEventListener("drop", function(e) {
    setFile(e.dataTransfer.files[0]);
});

document.querySelectorAll(".mode-card").forEach(function(card) {
    card.addEventListener("click", function() {
        document.querySelectorAll(".mode-card").forEach(function(c) {
            c.classList.remove("selected");
        });

        card.classList.add("selected");
        currentMode = card.dataset.mode;

        if (outputTitle && modeNames[currentMode]) {
            outputTitle.textContent = modeNames[currentMode];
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
    } catch (error) {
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

analyzeButton.addEventListener("click", async function() {
    if (!selectedFile) return;

    const formData = new FormData();
    formData.append("image", selectedFile);

    analyzeButton.disabled = true;
    analyzeButton.innerHTML = "Analyzing... <span>◌</span>";
    uploadMessage.textContent = "Generating quick points and links...";
    isLoadingNotes = true;

    try {
        // Step 1: Fast response with topic, 9 short points, and Explore links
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

        renderResult();
        saveHistoryEntry(latestResult);

        uploadMessage.textContent = "Short points & links ready! Loading detailed paragraphs...";
        showToast("Short points and links are ready.");

        const resultsEl = document.getElementById("results");
        if (resultsEl) {
            resultsEl.scrollIntoView({
                behavior: "smooth",
                block: "start"
            });
        }

        // Step 2: Fetch 6-7 five-line paragraphs right after
        const descResponse = await fetch("/api/description", {
            method: "POST",
            body: formData
        });
        const descData = await readJsonResponse(descResponse);

        isLoadingNotes = false;

        if (descResponse.ok && Array.isArray(descData.notes)) {
            latestResult.notes = descData.notes;
            saveHistoryEntry(latestResult);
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

document.querySelectorAll("[data-scroll]").forEach(function(button) {
    button.addEventListener("click", function() {
        const target = document.getElementById(button.dataset.scroll);
        if (target) {
            target.scrollIntoView({
                behavior: "smooth"
            });
        }
    });
});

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

function loadHistory() {
    try {
        return JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
    } catch {
        return [];
    }
}

function saveHistoryEntry(resultObj) {
    if (!resultObj || !resultObj.topic) return;
    const items = loadHistory();
    const entry = {
        id: Date.now(),
        time: new Date().toLocaleString(),
        topic: resultObj.topic,
        filename: resultObj.filename || "Study image",
        result: resultObj
    };
    const updated = [entry, ...items].slice(0, 20);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(updated));
    renderHistory();
}

function renderHistory() {
    if (!historyListEl) return;
    const items = loadHistory();
    if (!items.length) {
        historyListEl.innerHTML = `<p class="result-note">No study history yet.</p>`;
        return;
    }

    historyListEl.innerHTML = items.map(item => `
        <div class="history-item">
            <div>
                <strong>${escapeHtml(item.topic)}</strong><br>
                <small class="file-hint">${escapeHtml(item.filename)} · ${escapeHtml(item.time)}</small>
            </div>
            <button type="button" class="history-open-btn" data-id="${item.id}">Open</button>
        </div>
    `).join("");

    historyListEl.querySelectorAll(".history-open-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            const found = loadHistory().find(x => String(x.id) === btn.dataset.id);
            if (!found || !found.result) return;
            latestResult = found.result;
            currentMode = currentMode && modeNames[currentMode] ? currentMode : "points";
            if (outputTitle && modeNames[currentMode]) {
                outputTitle.textContent = modeNames[currentMode];
            }
            renderResult();
            document.getElementById("results")?.scrollIntoView({ behavior: "smooth", block: "start" });
            showToast(`Opened "${found.topic}"`);
        });
    });
}

if (clearHistoryBtn) {
    clearHistoryBtn.addEventListener("click", () => {
        localStorage.removeItem(HISTORY_KEY);
        renderHistory();
        showToast("History cleared.");
    });
}

if (openSettingsBtn && settingsModal) {
    openSettingsBtn.addEventListener("click", () => {
        applyProfileUI();
        settingsModal.hidden = false;
    });
}

if (closeSettingsBtn && settingsModal) {
    closeSettingsBtn.addEventListener("click", () => {
        settingsModal.hidden = true;
    });
    settingsModal.addEventListener("click", (e) => {
        if (e.target === settingsModal) settingsModal.hidden = true;
    });
}

applyProfileUI();
renderHistory();

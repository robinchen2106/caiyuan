// Global variables
let currentGroups = [];
let selectedGroupId = null;
let selectedFiles = [];
let editSelectedFiles = [];
let editKeepImageIds = [];
let currentProjects = [];
let currentProjectId = null;

// Initialize
document.addEventListener('DOMContentLoaded', function () {
    // Set default date to today
    const today = new Date().toISOString().split('T')[0];
    document.getElementById('noteDate').value = today;

    // Load groups
    loadGroups();

    // Setup form handlers
    setupFormHandlers();

    // Setup image selection
    setupImageSelection();

    // Load user info (for team display)
    loadUserInfo();

    // Load available projects for switch modal
    loadProjects();
});

// ============ Sidebar Toggle for Mobile ============

function toggleSidebar() {
    const sidebar = document.querySelector('.sidebar');
    if (!sidebar) {
        return;
    }

    if (window.innerWidth <= 768) {
        if (getComputedStyle(sidebar).display === 'none') {
            sidebar.style.display = 'block';
        } else {
            sidebar.style.display = 'none';
        }
    }
}

function toggleGroupList() {
    const groupList = document.getElementById('groupList');
    const collapseIcon = document.getElementById('collapseIcon');

    if (groupList.classList.contains('collapsed')) {
        groupList.classList.remove('collapsed');
        collapseIcon.textContent = '▼'; // Down means expanded
    } else {
        groupList.classList.add('collapsed');
        collapseIcon.textContent = '►'; // Right means collapsed
    }
}

// Reset sidebar visibility on resize
window.addEventListener('resize', function () {
    const sidebar = document.querySelector('.sidebar');
    if (!sidebar) {
        return;
    }

    if (window.innerWidth > 768) {
        sidebar.style.display = ''; // Remove inline style to revert to CSS
    } else {
        // On mobile, let it follow the toggle state or default hidden
        if (sidebar.style.display === '') {
            sidebar.style.display = 'none';
        }
    }
});

// Run on load to set initial state correctly if starting on mobile
window.addEventListener('load', function () {
    const sidebar = document.querySelector('.sidebar');
    if (!sidebar) {
        return;
    }

    if (window.innerWidth <= 768) {
        sidebar.style.display = 'none';
    }
});

// ============ Toast Notification ============

function showToast(message, type = 'success') {
    const toast = document.getElementById('toast');
    toast.textContent = message;
    toast.className = 'toast ' + type;
    toast.classList.add('show');

    setTimeout(() => {
        toast.classList.remove('show');
    }, 3000);
}

// ============ Modal Functions ============

function showModal(modalId) {
    document.getElementById(modalId).classList.add('show');
}

function closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (!modal) {
        return;
    }

    modal.classList.remove('show');

    // Clear edit modal data
    if (modalId === 'editNoteModal') {
        editSelectedFiles = [];
        editKeepImageIds = [];
        document.getElementById('editImagePreviewList').innerHTML = '';
        document.getElementById('editNoteImages').value = '';
        document.getElementById('editCameraInput').value = '';
    } else if (modalId === 'changePasswordModal') {
        modal.remove();
    }
}

function showCreateGroupModal() {
    document.getElementById('newGroupName').value = '';
    showModal('createGroupModal');
}

function showEditGroupModal(groupId, groupName) {
    document.getElementById('editGroupId').value = groupId;
    document.getElementById('editGroupName').value = groupName;
    showModal('editGroupModal');
}

// ============ Tab Functions ============

function hasSelectOption(select, value) {
    return Array.from(select.options).some(option => option.value === value);
}

function syncGroupSelectionOnTabSwitch(targetTabName) {
    const noteGroupSelect = document.getElementById('noteGroup');
    const browseGroupSelect = document.getElementById('browseGroup');

    if (!noteGroupSelect || !browseGroupSelect) {
        return;
    }

    if (targetTabName === 'browse') {
        const sourceValue = noteGroupSelect.value;
        if (hasSelectOption(browseGroupSelect, sourceValue)) {
            browseGroupSelect.value = sourceValue;
        }
    }

    if (targetTabName === 'record') {
        const sourceValue = browseGroupSelect.value;
        if (hasSelectOption(noteGroupSelect, sourceValue)) {
            noteGroupSelect.value = sourceValue;
        }
    }
}

function switchTab(tabName) {
    syncGroupSelectionOnTabSwitch(tabName);

    // Update tab buttons
    document.querySelectorAll('.tab').forEach(tab => {
        tab.classList.remove('active');
    });
    document.querySelector(`.tab[data-tab="${tabName}"]`).classList.add('active');

    // Update tab content
    document.querySelectorAll('.tab-content').forEach(content => {
        content.classList.remove('active');
    });
    document.getElementById(tabName + 'Tab').classList.add('active');

    // Load content if browsing
    if (tabName === 'browse') {
        loadBrowseContent();
    }
}

// ============ Group Functions ============

async function loadGroups() {
    try {
        const response = await fetch('/api/groups');
        currentGroups = await response.json();

        // Sort groups alphabetically by name
        currentGroups.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));

        renderGroupList();
        updateGroupSelects();
    } catch (error) {
        showToast('加载品类失败', 'error');
    }
}

function renderGroupList() {
    const groupList = document.getElementById('groupList');

    if (currentGroups.length === 0) {
        groupList.innerHTML = `
            <div class="empty-state">
                <p>暂无品类</p>
                <p>点击上方按钮创建品类</p>
            </div>
        `;
        return;
    }

    groupList.innerHTML = currentGroups.map(group => `
        <div class="group-item ${selectedGroupId === group.id ? 'active' : ''}" 
             onclick="selectGroup(${group.id})" data-id="${group.id}">
            <span class="group-name">${escapeHtml(group.name)}</span>
            <div class="group-actions">
                <button class="action-btn" onclick="event.stopPropagation(); showEditGroupModal(${group.id}, '${escapeHtml(group.name)}')" title="编辑">
                    ✏️
                </button>
                <button class="action-btn" onclick="event.stopPropagation(); deleteGroup(${group.id})" title="删除">
                    🗑️
                </button>
            </div>
        </div>
    `).join('');
}

function updateGroupSelects() {
    const selects = ['noteGroup', 'browseGroup', 'editNoteGroup'];

    selects.forEach(selectId => {
        const select = document.getElementById(selectId);
        if (!select) return;

        const currentValue = select.value;
        const isOptional = selectId === 'browseGroup';

        select.innerHTML = isOptional
            ? '<option value="">全部品类</option>'
            : '<option value="">请选择品类</option>';

        currentGroups.forEach(group => {
            const option = document.createElement('option');
            option.value = group.id;
            option.textContent = group.name;
            select.appendChild(option);
        });

        // Restore previous value if it still exists
        if (currentValue && currentGroups.some(g => g.id == currentValue)) {
            select.value = currentValue;
        }
    });
}

function selectGroup(groupId) {
    selectedGroupId = groupId;
    renderGroupList();
}

async function createGroup() {
    const name = document.getElementById('newGroupName').value.trim();

    if (!name) {
        showToast('请输入品类名称', 'error');
        return;
    }

    try {
        const response = await fetch('/api/groups', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name })
        });

        const data = await response.json();

        if (response.ok) {
            showToast('品类创建成功');
            closeModal('createGroupModal');
            loadGroups();
        } else {
            showToast(data.error || '创建失败', 'error');
        }
    } catch (error) {
        showToast('创建失败', 'error');
    }
}

async function updateGroup() {
    const groupId = document.getElementById('editGroupId').value;
    const name = document.getElementById('editGroupName').value.trim();

    if (!name) {
        showToast('请输入品类名称', 'error');
        return;
    }

    try {
        const response = await fetch(`/api/groups/${groupId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name })
        });

        const data = await response.json();

        if (response.ok) {
            showToast('品类更新成功');
            closeModal('editGroupModal');
            loadGroups();
        } else {
            showToast(data.error || '更新失败', 'error');
        }
    } catch (error) {
        showToast('更新失败', 'error');
    }
}

async function deleteGroup(groupId) {
    if (!confirm('确定要删除这个品类吗？品类内的所有笔记和图片都将被删除。')) {
        return;
    }

    try {
        const response = await fetch(`/api/groups/${groupId}`, {
            method: 'DELETE'
        });

        if (response.ok) {
            showToast('品类删除成功');
            if (selectedGroupId === groupId) {
                selectedGroupId = null;
            }
            loadGroups();
            loadBrowseContent();
        } else {
            const data = await response.json();
            showToast(data.error || '删除失败', 'error');
        }
    } catch (error) {
        showToast('删除失败', 'error');
    }
}

// ============ Image Selection ============

// Helper to create thumbnails
async function createThumbnail(file) {
    if (!file.type.startsWith('image/')) {
        return URL.createObjectURL(file);
    }

    // Try using createImageBitmap for better performance if available
    if (window.createImageBitmap) {
        try {
            const img = await createImageBitmap(file);
            const MAX_WIDTH = 150;
            const MAX_HEIGHT = 150;
            let width = img.width;
            let height = img.height;

            if (width > height) {
                if (width > MAX_WIDTH) {
                    height = Math.round(height * (MAX_WIDTH / width));
                    width = MAX_WIDTH;
                }
            } else {
                if (height > MAX_HEIGHT) {
                    width = Math.round(width * (MAX_HEIGHT / height));
                    height = MAX_HEIGHT;
                }
            }

            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;

            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, width, height);
            img.close(); // Release memory immediately

            return new Promise((resolve, reject) => {
                canvas.toBlob((blob) => {
                    if (blob) {
                        resolve(URL.createObjectURL(blob));
                    } else {
                        reject(new Error('Thumbnail generation failed'));
                    }
                }, file.type, 0.7);
            });
        } catch (e) {
            console.warn('createImageBitmap failed, falling back to Image()', e);
        }
    }

    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();

        img.onload = () => {
            URL.revokeObjectURL(url);

            const MAX_WIDTH = 150;
            const MAX_HEIGHT = 150;
            let width = img.width;
            let height = img.height;

            if (width > height) {
                if (width > MAX_WIDTH) {
                    height = Math.round(height * (MAX_WIDTH / width));
                    width = MAX_WIDTH;
                }
            } else {
                if (height > MAX_HEIGHT) {
                    width = Math.round(width * (MAX_HEIGHT / height));
                    height = MAX_HEIGHT;
                }
            }

            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;

            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, width, height);

            canvas.toBlob((blob) => {
                if (blob) {
                    resolve(URL.createObjectURL(blob));
                } else {
                    reject(new Error('Thumbnail generation failed'));
                }
            }, file.type, 0.7);
        };

        img.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error('Image load failed'));
        };

        img.src = url;
    });
}

function isMobileDevice() {
    const ua = navigator.userAgent || navigator.vendor || window.opera;
    return /android|iphone|ipad|ipod|mobile/i.test(ua) || navigator.maxTouchPoints > 1;
}

async function processNoteFiles(files) {
    const submitButton = document.querySelector('#noteForm button[type="submit"]');
    const originalText = submitButton.textContent;

    if (files.length === 0) return;

    submitButton.disabled = true;
    submitButton.textContent = '处理图片中...';

    try {
        for (const file of files) {
            if (!selectedFiles.some(item => item.file.name === file.name && item.file.size === file.size)) {
                try {
                    await new Promise(resolve => setTimeout(resolve, 0));
                    const thumbnail = await createThumbnail(file);
                    // Create a stable copy of the file data so iOS Safari cannot invalidate it
                    // when the input element's value is cleared after selection.
                    let stableFile = file;
                    try {
                        const buf = await file.arrayBuffer();
                        stableFile = new File([buf], file.name, { type: file.type, lastModified: file.lastModified });
                    } catch (copyErr) {
                        console.warn('File copy failed, using original:', copyErr);
                    }
                    selectedFiles.push({ file: stableFile, thumbnail });
                } catch (err) {
                    console.error('Thumbnail error', err);
                    selectedFiles.push({ file, thumbnail: URL.createObjectURL(file) });
                }
            }
        }
        renderImagePreviews();
    } finally {
        submitButton.disabled = false;
        submitButton.textContent = originalText;
    }
}

async function processEditFiles(files) {
    const submitButton = document.querySelector('#editNoteModal .btn-primary');
    const originalText = submitButton.textContent;

    if (files.length === 0) return;

    submitButton.disabled = true;
    submitButton.textContent = '处理图片中...';

    try {
        for (const file of files) {
            if (!document.getElementById('editNoteModal').classList.contains('show')) {
                break;
            }

            if (!editSelectedFiles.some(item => item.file.name === file.name && item.file.size === file.size)) {
                try {
                    await new Promise(resolve => setTimeout(resolve, 0));
                    const thumbnail = await createThumbnail(file);

                    if (!document.getElementById('editNoteModal').classList.contains('show')) {
                        break;
                    }

                    // Create a stable copy of the file data so iOS Safari cannot invalidate it
                    // when the input element's value is cleared after selection.
                    let stableFile = file;
                    try {
                        const buf = await file.arrayBuffer();
                        stableFile = new File([buf], file.name, { type: file.type, lastModified: file.lastModified });
                    } catch (copyErr) {
                        console.warn('File copy failed, using original:', copyErr);
                    }

                    editSelectedFiles.push({ file: stableFile, thumbnail });
                } catch (err) {
                    if (!document.getElementById('editNoteModal').classList.contains('show')) {
                        break;
                    }
                    editSelectedFiles.push({ file, thumbnail: URL.createObjectURL(file) });
                }
            }
        }

        if (document.getElementById('editNoteModal').classList.contains('show')) {
            renderEditImagePreviews();
        }
    } finally {
        if (document.getElementById('editNoteModal').classList.contains('show')) {
            submitButton.textContent = originalText;
            submitButton.disabled = false;
        }
    }
}

function openCameraCapture(target) {
    const isMobile = isMobileDevice();

    if (target === 'note') {
        if (isMobile) {
            document.getElementById('noteCameraInput').click();
        } else {
            showToast('当前设备不是手机，已切换为选择图片');
            document.getElementById('noteImages').click();
        }
        return;
    }

    if (target === 'edit') {
        if (isMobile) {
            document.getElementById('editCameraInput').click();
        } else {
            showToast('当前设备不是手机，已切换为选择图片');
            document.getElementById('editNoteImages').click();
        }
    }
}

function setupImageSelection() {
    const noteImagesInput = document.getElementById('noteImages');
    const noteCameraInput = document.getElementById('noteCameraInput');
    const editImagesInput = document.getElementById('editNoteImages');
    const editCameraInput = document.getElementById('editCameraInput');

    noteImagesInput.addEventListener('change', async function (e) {
        const files = Array.from(e.target.files);
        await processNoteFiles(files);
        e.target.value = '';
    });

    noteCameraInput.addEventListener('change', async function (e) {
        const files = Array.from(e.target.files);
        await processNoteFiles(files);
        e.target.value = '';
    });

    editImagesInput.addEventListener('change', async function (e) {
        const files = Array.from(e.target.files);
        await processEditFiles(files);
        e.target.value = '';
    });

    editCameraInput.addEventListener('change', async function (e) {
        const files = Array.from(e.target.files);
        await processEditFiles(files);
        e.target.value = '';
    });
}

function renderImagePreviews() {
    const container = document.getElementById('imagePreviewList');
    container.innerHTML = selectedFiles.map((item, index) => {
        // Use the generated thumbnail
        const url = item.thumbnail;
        return `
            <div class="image-preview-item">
                <img src="${url}" alt="${escapeHtml(item.file.name)}">
                <button type="button" class="remove-btn" onclick="removeSelectedImage(${index})">×</button>
            </div>
        `;
    }).join('');
}

function removeSelectedImage(index) {
    if (selectedFiles[index] && selectedFiles[index].thumbnail) {
        URL.revokeObjectURL(selectedFiles[index].thumbnail);
    }
    selectedFiles.splice(index, 1);
    renderImagePreviews();
}

function renderEditImagePreviews() {
    const container = document.getElementById('editImagePreviewList');
    container.innerHTML = editSelectedFiles.map((item, index) => {
        const url = item.thumbnail;
        return `
            <div class="image-preview-item">
                <img src="${url}" alt="${escapeHtml(item.file.name)}">
                <button type="button" class="remove-btn" onclick="removeEditSelectedImage(${index})">×</button>
            </div>
        `;
    }).join('');
}

function removeEditSelectedImage(index) {
    if (editSelectedFiles[index] && editSelectedFiles[index].thumbnail) {
        URL.revokeObjectURL(editSelectedFiles[index].thumbnail);
    }
    editSelectedFiles.splice(index, 1);
    renderEditImagePreviews();
}


// ============ Chunked Upload ============

function generateUUID() {
    if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
        var r = Math.random() * 16 | 0, v = c == 'x' ? r : (r & 0x3 | 0x8);
        return v.toString(16);
    });
}

async function uploadChunkedFile(file, onProgress) {
    // Use smaller chunks on mobile to keep each upload request short on slow connections
    const CHUNK_SIZE = isMobileDevice() ? 1 * 1024 * 1024 : 4 * 1024 * 1024; // 1MB mobile / 4MB desktop
    const totalChunks = Math.ceil(file.size / CHUNK_SIZE);

    // UUID for this file upload session
    const fileUuid = generateUUID();

    for (let i = 0; i < totalChunks; i++) {
        const start = i * CHUNK_SIZE;
        const end = Math.min(file.size, start + CHUNK_SIZE);
        const chunk = file.slice(start, end);

        const chunkFormData = new FormData();
        chunkFormData.append('file', chunk);
        chunkFormData.append('dzuuid', fileUuid);
        chunkFormData.append('dzchunkindex', i);
        chunkFormData.append('dztotalchunkcount', totalChunks); // Ensure consistent casing

        try {
            const response = await fetch('/api/upload/chunk', {
                method: 'POST',
                body: chunkFormData
            });

            if (!response.ok) {
                throw new Error(`Upload failed for chunk ${i}`);
            }

            if (onProgress) {
                onProgress((i + 1) / totalChunks * 100);
            }
        } catch (error) {
            console.error('Chunk upload error:', error);
            throw error;
        }
    }

    // Merge
    const mergeResponse = await fetch('/api/upload/merge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            dzuuid: fileUuid,
            filename: file.name,
            dztotalchunkcount: totalChunks
        })
    });

    if (!mergeResponse.ok) {
        throw new Error('Merge failed');
    }

    return await mergeResponse.json();
}

/**
 * Process files for upload, using chunked upload for large files or large batches.
 * @param {File[]} files - List of files to process
 * @returns {Promise<{uploadedChunks: any[], smallFiles: File[]}>}
 */
async function processFilesForUpload(files) {
    const onMobile = isMobileDevice();
    const CHUNK_THRESHOLD = 5 * 1024 * 1024; // 5MB
    const MAX_BATCH_SIZE = 10 * 1024 * 1024; // 10MB limit for non-chunked batch
    const uploadedChunks = [];
    const smallFiles = [];
    let totalSmallSize = 0;

    for (const file of files) {
        // On mobile, always use chunked upload so that the final note-save request
        // carries only small text/reference data (not raw image bytes).  This avoids
        // large single-request uploads that frequently fail on slow mobile connections.
        // On desktop: chunk large files (>5MB) or batches that exceed the batch limit.
        if (onMobile || file.size > CHUNK_THRESHOLD || (totalSmallSize + file.size > MAX_BATCH_SIZE)) {
            showToast(`正在分块上传: ${file.name}...`, 'info');
            // This might throw, caller should handle try/catch
            const result = await uploadChunkedFile(file);
            uploadedChunks.push(result);
        } else {
            smallFiles.push(file);
            totalSmallSize += file.size;
        }
    }

    return { uploadedChunks, smallFiles };
}

// ============ Form Handlers ============

function setupFormHandlers() {
    // Note form
    document.getElementById('noteForm').addEventListener('submit', async function (e) {
        e.preventDefault();

        const content = document.getElementById('noteContent').value.trim();
        const date = document.getElementById('noteDate').value;
        const groupId = document.getElementById('noteGroup').value;

        if (!content && selectedFiles.length === 0) {
            showToast('请输入笔记内容或上传图片', 'error');
            return;
        }

        if (!groupId) {
            showToast('请选择品类', 'error');
            return;
        }

        const submitButton = document.querySelector('#noteForm button[type="submit"]');
        const originalButtonText = submitButton.textContent;
        submitButton.disabled = true;
        submitButton.textContent = '上传中...';

        try {
            // Process files (using shared chunked logic)
            const filesToUpload = selectedFiles.map(item => item.file);
            const { uploadedChunks, smallFiles } = await processFilesForUpload(filesToUpload);

            const formData = new FormData();
            formData.append('content', content);
            formData.append('date', date);
            formData.append('group_id', groupId);
            formData.append('uploaded_chunks', JSON.stringify(uploadedChunks));

            smallFiles.forEach(file => {
                formData.append('images', file);
            });

            const response = await fetch('/api/notes', {
                method: 'POST',
                body: formData
            });

            const data = await response.json();

            if (response.ok) {
                showToast('笔记保存成功');
                document.getElementById('noteContent').value = '';
                document.getElementById('noteImages').value = '';
                selectedFiles = [];
                renderImagePreviews();
            } else {
                showToast(data.error || '保存失败', 'error');
            }
        } catch (error) {
            showToast('保存失败: ' + error.message, 'error');
        } finally {
            submitButton.disabled = false;
            submitButton.textContent = originalButtonText;
        }
    });
}

// ============ Browse Functions ============

async function loadBrowseContent() {
    const groupId = document.getElementById('browseGroup').value;
    await loadNotes(groupId);
}

async function loadNotes(groupId) {
    try {
        let url = '/api/notes';
        if (groupId) {
            url += `?group_id=${groupId}`;
        }

        const response = await fetch(url);
        const notes = await response.json();
        renderNotes(notes);
    } catch (error) {
        showToast('加载笔记失败', 'error');
    }
}

function renderNotes(notes) {
    const notesList = document.getElementById('notesList');

    if (notes.length === 0) {
        notesList.innerHTML = `
            <div class="empty-state">
                <p>暂无笔记</p>
                <p>切换到"记录笔记"标签创建新笔记</p>
            </div>
        `;
        return;
    }

    notesList.innerHTML = notes.map(note => {
        const imagesHtml = note.images && note.images.length > 0
            ? `<div class="note-card-images">
                ${note.images.map(img => {
                // Use thumbnail if available, otherwise fallback to original
                const imageSrc = img.url || `/media/${currentProjectId}/${img.filename}`;
                const thumbSrc = img.thumbnail_url || imageSrc;
                return `
                    <div class="note-image-item" onclick="showImageModal('${imageSrc}', '${escapeHtml(img.original_filename)}')">
                        <img src="${thumbSrc}" alt="${escapeHtml(img.original_filename)}" loading="lazy" onerror="this.onerror=null;this.src='${imageSrc}'">
                    </div>
                `}).join('')}
               </div>`
            : '';

        const authorHtml = note.author ? `<span>👤 ${escapeHtml(note.author)}</span>` : '';

        return `
            <div class="note-card" data-id="${note.id}">
                <div class="note-card-header">
                    <div class="note-card-meta">
                        <span>📅 ${note.date}</span>
                        <span>📁 ${escapeHtml(note.group_name)}</span>
                        ${authorHtml}
                    </div>
                    <div class="note-card-actions">
                        <button class="btn btn-sm btn-outline" onclick="showEditNoteModal(${note.id})">编辑</button>
                    </div>
                </div>
                <div class="note-card-body">
                    <div class="note-card-content">${formatNoteContentWithLinks(note.content)}</div>
                    ${imagesHtml}
                </div>
            </div>
        `;
    }).join('');
}

// ============ Note CRUD ============

async function showEditNoteModal(noteId) {
    try {
        const response = await fetch('/api/notes');
        const notes = await response.json();
        const note = notes.find(n => n.id === noteId);

        if (note) {
            document.getElementById('editNoteId').value = note.id;
            document.getElementById('editNoteDate').value = note.date;
            document.getElementById('editNoteGroup').value = note.group_id;
            document.getElementById('editNoteContent').value = note.content;

            // Reset edit state
            editSelectedFiles = [];
            editKeepImageIds = note.images ? note.images.map(img => img.id) : [];

            // Show existing images
            renderExistingImages(note.images || []);
            renderEditImagePreviews();

            showModal('editNoteModal');
        }
    } catch (error) {
        showToast('加载笔记失败', 'error');
    }
}

function renderExistingImages(images) {
    const container = document.getElementById('editExistingImages');

    if (images.length === 0) {
        container.innerHTML = '<p style="color: #6c757d;">暂无图片</p>';
        return;
    }

    container.innerHTML = images.map(img => {
        const isKept = editKeepImageIds.includes(img.id);
        // Use thumbnail if available, otherwise fallback to original
        const imageSrc = img.url || `/media/${currentProjectId}/${img.filename}`;
        const thumbSrc = img.thumbnail_url || imageSrc;

        return `
            <div class="existing-image-item ${isKept ? '' : 'removed'}" data-id="${img.id}">
                <img src="${thumbSrc}" alt="${escapeHtml(img.original_filename)}" loading="lazy" onerror="this.onerror=null;this.src='${imageSrc}'">
                <button type="button" class="remove-btn" onclick="toggleExistingImage(${img.id})">${isKept ? '×' : '+'}</button>
            </div>
        `;
    }).join('');
}

function toggleExistingImage(imageId) {
    const index = editKeepImageIds.indexOf(imageId);
    if (index > -1) {
        editKeepImageIds.splice(index, 1);
    } else {
        editKeepImageIds.push(imageId);
    }

    // Update UI
    const item = document.querySelector(`.existing-image-item[data-id="${imageId}"]`);
    if (item) {
        const isKept = editKeepImageIds.includes(imageId);
        item.classList.toggle('removed', !isKept);
        item.querySelector('.remove-btn').textContent = isKept ? '×' : '+';
    }
}

async function updateNote() {
    const noteId = document.getElementById('editNoteId').value;
    const content = document.getElementById('editNoteContent').value.trim();
    const date = document.getElementById('editNoteDate').value;
    const groupId = document.getElementById('editNoteGroup').value;

    if (!content && editKeepImageIds.length === 0 && editSelectedFiles.length === 0) {
        showToast('请输入笔记内容或保留/添加图片', 'error');
        return;
    }

    if (!groupId) {
        showToast('请选择品类', 'error');
        return;
    }

    const submitButton = document.querySelector('#editNoteModal .btn-primary'); // Assuming it's the primary button
    const originalButtonText = submitButton.textContent;
    submitButton.disabled = true;
    submitButton.textContent = '更新中...';

    try {
        // Process new files (using shared chunked logic)
        const filesToUpload = editSelectedFiles.map(item => item.file);
        const { uploadedChunks, smallFiles } = await processFilesForUpload(filesToUpload);

        const formData = new FormData();
        formData.append('content', content);
        formData.append('date', date);
        formData.append('group_id', groupId);
        formData.append('keep_images', JSON.stringify(editKeepImageIds));
        formData.append('uploaded_chunks', JSON.stringify(uploadedChunks));

        smallFiles.forEach(file => {
            formData.append('images', file);
        });

        const response = await fetch(`/api/notes/${noteId}`, {
            method: 'PUT',
            body: formData
        });

        const data = await response.json();

        if (response.ok) {
            showToast('笔记更新成功');
            closeModal('editNoteModal');
            loadBrowseContent();
        } else {
            showToast(data.error || '更新失败', 'error');
        }
    } catch (error) {
        showToast('更新失败: ' + error.message, 'error');
    } finally {
        submitButton.disabled = false;
        submitButton.textContent = originalButtonText;
    }
}

async function deleteCurrentNote() {
    const noteId = document.getElementById('editNoteId').value;
    if (noteId) {
        const success = await deleteNote(noteId);
        if (success) {
            closeModal('editNoteModal');
        }
    }
}

async function deleteNote(noteId) {
    if (!confirm('确定要删除这条笔记吗？关联的图片也将被删除。')) {
        return false;
    }

    try {
        const response = await fetch(`/api/notes/${noteId}`, {
            method: 'DELETE'
        });

        if (response.ok) {
            showToast('笔记删除成功');
            loadBrowseContent();
            return true;
        } else {
            const data = await response.json();
            showToast(data.error || '删除失败', 'error');
            return false;
        }
    } catch (error) {
        showToast('删除失败', 'error');
        return false;
    }
}

// ============ Image Modal ============

function showImageModal(src, title) {
    document.getElementById('modalImage').src = src;
    document.getElementById('imageModalTitle').textContent = title;
    showModal('imageModal');
}

// ============ Utility Functions ============

function escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function trimTrailingUrlPunctuation(url) {
    const trailingPattern = /[.,!?;:)}\]"'\u3002\uff0c\uff1b\uff1a\uff01\uff1f\u3001\u300d\u300f\u3011\uff09]+$/;
    const match = url.match(trailingPattern);
    if (!match) {
        return { cleanUrl: url, trailing: '' };
    }

    const trailing = match[0];
    return {
        cleanUrl: url.slice(0, -trailing.length),
        trailing
    };
}

function formatNoteContentWithLinks(content) {
    const escaped = escapeHtml(content || '');
    const urlPattern = /(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+)/gi;

    return escaped.replace(urlPattern, (match) => {
        const { cleanUrl, trailing } = trimTrailingUrlPunctuation(match);
        if (!cleanUrl) {
            return match;
        }

        const href = cleanUrl.startsWith('www.') ? `https://${cleanUrl}` : cleanUrl;
        return `<a href="${href}" target="_blank" rel="noopener noreferrer">${cleanUrl}</a>${trailing}`;
    });
}

// Close modals on outside click
document.addEventListener('click', function (e) {
    if (e.target.classList.contains('modal')) {
        const modalId = e.target.id;
        closeModal(modalId);
    }
});

// Close modals on Escape key
document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
        document.querySelectorAll('.modal.show').forEach(modal => {
            closeModal(modal.id);
        });
    }
});

// ============ User Info ============

async function loadUserInfo() {
    try {
        const response = await fetch('/api/user/info');
        const user = await response.json();

        if (user.team_name) {
            const teamBadge = document.getElementById('teamBadge');
            if (teamBadge) {
                teamBadge.textContent = `${user.team_name}`;
                teamBadge.style.display = 'inline-block';
            }
        }

        if (user.current_project_id) {
            currentProjectId = user.current_project_id;
        }

        if (user.current_project_name) {
            const projectBadge = document.getElementById('projectBadge');
            if (projectBadge) {
                projectBadge.textContent = `${user.current_project_name}`;
                projectBadge.style.display = 'inline-block';
            }
        }
    } catch (error) {
        console.error('Failed to load user info:', error);
    }
}

async function loadProjects() {
    try {
        const response = await fetch('/api/projects');
        if (!response.ok) return;

        currentProjects = await response.json();
        const current = currentProjects.find(p => p.is_current);
        if (current) {
            currentProjectId = current.id;
        }
        updateProjectSwitchSelect();
    } catch (error) {
        console.error('Failed to load projects:', error);
    }
}

function updateProjectSwitchSelect() {
    const select = document.getElementById('switchProjectSelect');
    if (!select) return;

    select.innerHTML = '';
    currentProjects.forEach(project => {
        const option = document.createElement('option');
        option.value = project.id;
        option.textContent = project.name;
        if (project.id === currentProjectId || project.is_current) {
            option.selected = true;
        }
        select.appendChild(option);
    });
}

async function showSwitchProjectModal() {
    await loadProjects();
    showModal('switchProjectModal');
}

async function switchProject() {
    const select = document.getElementById('switchProjectSelect');
    const projectId = parseInt(select.value, 10);

    if (!projectId) {
        showToast('请选择项目', 'error');
        return;
    }

    try {
        const response = await fetch('/api/projects/switch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ project_id: projectId })
        });

        const data = await response.json();
        if (response.ok) {
            currentProjectId = projectId;
            showToast(`已切换到项目: ${data.project_name}`);
            closeModal('switchProjectModal');

            await Promise.all([loadUserInfo(), loadProjects(), loadGroups()]);
            loadBrowseContent();

            const adminTab = document.getElementById('adminTab');
            if (adminTab && adminTab.classList.contains('active')) {
                loadAdminData();
            }
        } else {
            showToast(data.error || '切换失败', 'error');
        }
    } catch (error) {
        showToast('切换失败', 'error');
    }
}

// ============ Password Change ============

function ensureChangePasswordModal() {
    let modal = document.getElementById('changePasswordModal');

    if (modal) {
        return modal;
    }

    modal = document.createElement('div');
    modal.className = 'modal';
    modal.id = 'changePasswordModal';
    modal.setAttribute('autocomplete', 'off');
    modal.setAttribute('data-lpignore', 'true');
    modal.setAttribute('data-1p-ignore', 'true');
    modal.innerHTML = `
        <div class="modal-content">
            <div class="modal-header">
                <h3>修改密码</h3>
                <button class="close-btn" onclick="closeModal('changePasswordModal')">&times;</button>
            </div>
            <div class="modal-body">
                <div class="form-group">
                    <label for="oldPassword">原密码</label>
                    <input type="password" id="oldPassword" placeholder="请输入原密码" autocomplete="current-password" data-lpignore="true" data-1p-ignore="true">
                </div>
                <div class="form-group">
                    <label for="newPassword">新密码</label>
                    <input type="password" id="newPassword" placeholder="请输入新密码" autocomplete="new-password" data-lpignore="true" data-1p-ignore="true">
                </div>
                <div class="form-group">
                    <label for="confirmNewPassword">确认新密码</label>
                    <input type="password" id="confirmNewPassword" placeholder="请再次输入新密码" autocomplete="new-password" data-lpignore="true" data-1p-ignore="true">
                </div>
            </div>
            <div class="modal-footer">
                <button class="btn btn-outline" onclick="closeModal('changePasswordModal')">取消</button>
                <button class="btn btn-primary" onclick="changePassword()">保存</button>
            </div>
        </div>
    `;

    document.body.appendChild(modal);
    return modal;
}

function showChangePasswordModal() {
    ensureChangePasswordModal();
    document.getElementById('oldPassword').value = '';
    document.getElementById('newPassword').value = '';
    document.getElementById('confirmNewPassword').value = '';
    showModal('changePasswordModal');
}

async function changePassword() {
    const oldPassword = document.getElementById('oldPassword').value;
    const newPassword = document.getElementById('newPassword').value;
    const confirmNewPassword = document.getElementById('confirmNewPassword').value;

    if (!oldPassword || !newPassword || !confirmNewPassword) {
        showToast('请填写所有字段', 'error');
        return;
    }

    if (newPassword !== confirmNewPassword) {
        showToast('两次新密码不一致', 'error');
        return;
    }

    if (newPassword.length < 4) {
        showToast('新密码至少需要4个字符', 'error');
        return;
    }

    try {
        const response = await fetch('/api/change-password', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ old_password: oldPassword, new_password: newPassword })
        });

        const data = await response.json();

        if (response.ok) {
            showToast('密码修改成功');
            closeModal('changePasswordModal');
        } else {
            showToast(data.error || '修改失败', 'error');
        }
    } catch (error) {
        showToast('修改失败', 'error');
    }
}

// ============ Admin Functions ============

// Tab switching for admin
const originalSwitchTab = switchTab;
switchTab = function (tabName) {
    syncGroupSelectionOnTabSwitch(tabName);

    // Update tab buttons
    document.querySelectorAll('.tab').forEach(tab => {
        tab.classList.remove('active');
    });
    document.querySelector(`.tab[data-tab="${tabName}"]`).classList.add('active');

    // Update tab content
    document.querySelectorAll('.tab-content').forEach(content => {
        content.classList.remove('active');
    });
    document.getElementById(tabName + 'Tab').classList.add('active');

    // Load content
    if (tabName === 'browse') {
        loadBrowseContent();
    } else if (tabName === 'admin') {
        loadAdminData();
    }
};

async function loadAdminData() {
    await Promise.all([
        loadPendingUsers(),
        loadTeams(),
        loadAdminProjects(),
        loadAllUsers()
    ]);
}

// ============ Pending Users ============

async function loadPendingUsers() {
    try {
        const response = await fetch('/api/admin/users/pending');
        if (!response.ok) return;

        const users = await response.json();
        renderPendingUsers(users);
    } catch (error) {
        console.error('Failed to load pending users:', error);
    }
}

function renderPendingUsers(users) {
    const container = document.getElementById('pendingUsersList');
    if (!container) return;

    if (users.length === 0) {
        container.innerHTML = '<p class="empty-text">暂无待审核用户</p>';
        return;
    }

    container.innerHTML = users.map(user => `
        <div class="pending-user-item">
            <div class="user-info">
                <strong>${escapeHtml(user.username)}</strong>
                <span class="user-time">${user.created_at}</span>
            </div>
            <div class="user-actions">
                <button class="btn btn-sm btn-primary" onclick="approveUser(${user.id})">通过</button>
                <button class="btn btn-sm btn-danger" onclick="rejectUser(${user.id})">拒绝</button>
            </div>
        </div>
    `).join('');
}

async function approveUser(userId) {
    try {
        const response = await fetch(`/api/admin/users/${userId}/approve`, {
            method: 'POST'
        });

        if (response.ok) {
            showToast('用户已通过审核');
            loadAdminData();
        } else {
            const data = await response.json();
            showToast(data.error || '操作失败', 'error');
        }
    } catch (error) {
        showToast('操作失败', 'error');
    }
}

async function rejectUser(userId) {
    if (!confirm('确定要拒绝此用户吗？')) return;

    try {
        const response = await fetch(`/api/admin/users/${userId}/reject`, {
            method: 'POST'
        });

        if (response.ok) {
            showToast('用户已被拒绝');
            loadAdminData();
        } else {
            const data = await response.json();
            showToast(data.error || '操作失败', 'error');
        }
    } catch (error) {
        showToast('操作失败', 'error');
    }
}

// ============ User Teams ============

let allTeams = [];
let adminProjects = [];

async function loadTeams() {
    try {
        const response = await fetch('/api/admin/teams');
        if (!response.ok) return;

        allTeams = await response.json();
        renderTeams(allTeams);
    } catch (error) {
        console.error('Failed to load teams:', error);
    }
}

function renderTeams(teams) {
    const container = document.getElementById('teamsList');
    if (!container) return;

    if (teams.length === 0) {
        container.innerHTML = '<p class="empty-text">暂无用户组</p>';
        return;
    }

    container.innerHTML = teams.map(team => `
        <div class="team-item">
            <div class="team-info">
                <strong>${escapeHtml(team.name)}</strong>
                <span class="team-count">${team.member_count} 成员</span>
            </div>
            <div class="team-actions">
                <button class="btn btn-sm btn-outline" onclick="editTeam(${team.id}, '${escapeHtml(team.name)}')">编辑</button>
                <button class="btn btn-sm btn-danger" onclick="deleteTeam(${team.id})">删除</button>
            </div>
        </div>
    `).join('');
}

function showCreateTeamModal() {
    document.getElementById('newTeamName').value = '';
    showModal('createTeamModal');
}

async function createTeam() {
    const name = document.getElementById('newTeamName').value.trim();

    if (!name) {
        showToast('请输入用户组名称', 'error');
        return;
    }

    try {
        const response = await fetch('/api/admin/teams', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name })
        });

        const data = await response.json();

        if (response.ok) {
            showToast('用户组创建成功');
            closeModal('createTeamModal');
            loadAdminData();
        } else {
            showToast(data.error || '创建失败', 'error');
        }
    } catch (error) {
        showToast('创建失败', 'error');
    }
}

async function editTeam(teamId, currentName) {
    const newName = prompt('请输入新的用户组名称', currentName);
    if (!newName || newName.trim() === currentName) return;

    try {
        const response = await fetch(`/api/admin/teams/${teamId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: newName.trim() })
        });

        if (response.ok) {
            showToast('用户组更新成功');
            loadAdminData();
        } else {
            const data = await response.json();
            showToast(data.error || '更新失败', 'error');
        }
    } catch (error) {
        showToast('更新失败', 'error');
    }
}

async function deleteTeam(teamId) {
    if (!confirm('确定要删除此用户组吗？组内用户将被移出该组。')) return;

    try {
        const response = await fetch(`/api/admin/teams/${teamId}`, {
            method: 'DELETE'
        });

        if (response.ok) {
            showToast('用户组已删除');
            loadAdminData();
        } else {
            const data = await response.json();
            showToast(data.error || '删除失败', 'error');
        }
    } catch (error) {
        showToast('删除失败', 'error');
    }
}

// ============ Projects (Admin) ============

async function loadAdminProjects() {
    try {
        const response = await fetch('/api/admin/projects');
        if (!response.ok) return;

        adminProjects = await response.json();
        renderProjects(adminProjects);
    } catch (error) {
        console.error('Failed to load projects:', error);
    }
}

function renderProjects(projects) {
    const container = document.getElementById('projectsList');
    if (!container) return;

    if (projects.length === 0) {
        container.innerHTML = '<p class="empty-text">暂无项目</p>';
        return;
    }

    container.innerHTML = projects.map(project => `
        <div class="team-item">
            <div class="team-info">
                <strong>${escapeHtml(project.name)}</strong>
                <span class="team-count">${project.group_count} 品类 / ${project.note_count} 笔记</span>
            </div>
            <div class="team-actions">
                <button class="btn btn-sm btn-outline" onclick="editProject(${project.id}, '${escapeHtml(project.name)}')">编辑</button>
                <button class="btn btn-sm btn-danger" onclick="deleteProject(${project.id})">删除</button>
            </div>
        </div>
    `).join('');
}

function showCreateProjectModal() {
    const input = document.getElementById('newProjectName');
    if (input) {
        input.value = '';
    }
    showModal('createProjectModal');
}

async function createProject() {
    const name = document.getElementById('newProjectName').value.trim();
    if (!name) {
        showToast('请输入项目名称', 'error');
        return;
    }

    try {
        const response = await fetch('/api/admin/projects', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name })
        });

        const data = await response.json();
        if (response.ok) {
            showToast('项目创建成功');
            closeModal('createProjectModal');
            await Promise.all([loadAdminProjects(), loadProjects()]);
        } else {
            showToast(data.error || '创建失败', 'error');
        }
    } catch (error) {
        showToast('创建失败', 'error');
    }
}

async function editProject(projectId, currentName) {
    const newName = prompt('请输入新的项目名称', currentName);
    if (!newName || newName.trim() === currentName) return;

    try {
        const response = await fetch(`/api/admin/projects/${projectId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: newName.trim() })
        });

        const data = await response.json();
        if (response.ok) {
            showToast('项目更新成功');
            await Promise.all([loadAdminProjects(), loadProjects(), loadUserInfo()]);
        } else {
            showToast(data.error || '更新失败', 'error');
        }
    } catch (error) {
        showToast('更新失败', 'error');
    }
}

async function deleteProject(projectId) {
    if (!confirm('确定要删除此项目吗？如果项目下还有品类或笔记将无法删除。')) return;

    try {
        const response = await fetch(`/api/admin/projects/${projectId}`, {
            method: 'DELETE'
        });

        const data = await response.json();
        if (response.ok) {
            showToast('项目已删除');
            await Promise.all([loadAdminProjects(), loadProjects(), loadUserInfo(), loadGroups()]);
            loadBrowseContent();
        } else {
            showToast(data.error || '删除失败', 'error');
        }
    } catch (error) {
        showToast('删除失败', 'error');
    }
}

// ============ All Users ============

async function loadAllUsers() {
    try {
        const response = await fetch('/api/admin/users');
        if (!response.ok) return;

        const users = await response.json();
        renderAllUsers(users);
    } catch (error) {
        console.error('Failed to load users:', error);
    }
}

function renderAllUsers(users) {
    const tbody = document.querySelector('#usersTable tbody');
    if (!tbody) return;

    const statusMap = {
        'pending': '<span class="status-badge pending">待审核</span>',
        'approved': '<span class="status-badge approved">已通过</span>',
        'rejected': '<span class="status-badge rejected">已拒绝</span>'
    };

    tbody.innerHTML = users.map(user => `
        <tr>
            <td>${escapeHtml(user.username)}</td>
            <td>${user.role === 'admin' ? '<span class="role-badge admin">管理员</span>' : '用户'}</td>
            <td>${statusMap[user.status] || user.status}</td>
            <td>${user.team_name || '<span class="no-team">无</span>'}</td>
            <td>${user.created_at}</td>
            <td>
                ${user.role !== 'admin' ? `
                    <button class="btn btn-xs btn-outline" onclick="showAssignTeamModal(${user.id}, '${escapeHtml(user.username)}', ${user.team_id || 'null'})">分配组</button>
                    <button class="btn btn-xs btn-danger" onclick="deleteUser(${user.id})">删除</button>
                ` : ''}
            </td>
        </tr>
    `).join('');
}

function showAssignTeamModal(userId, username, currentTeamId) {
    document.getElementById('assignUserId').value = userId;
    document.getElementById('assignUserName').textContent = `为用户 "${username}" 分配用户组:`;

    const select = document.getElementById('assignTeamSelect');
    select.innerHTML = '<option value="">无用户组</option>';

    allTeams.forEach(team => {
        const option = document.createElement('option');
        option.value = team.id;
        option.textContent = team.name;
        if (team.id === currentTeamId) {
            option.selected = true;
        }
        select.appendChild(option);
    });

    showModal('assignTeamModal');
}

async function assignTeam() {
    const userId = document.getElementById('assignUserId').value;
    const teamId = document.getElementById('assignTeamSelect').value || null;

    try {
        const response = await fetch(`/api/admin/users/${userId}/team`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ team_id: teamId ? parseInt(teamId) : null })
        });

        const data = await response.json();

        if (response.ok) {
            showToast('用户组分配成功');
            closeModal('assignTeamModal');
            loadAdminData();
        } else {
            showToast(data.error || '分配失败', 'error');
        }
    } catch (error) {
        showToast('分配失败', 'error');
    }
}

async function deleteUser(userId) {
    if (!confirm('确定要删除此用户吗？')) return;

    try {
        const response = await fetch(`/api/admin/users/${userId}`, {
            method: 'DELETE'
        });

        if (response.ok) {
            showToast('用户已删除');
            loadAdminData();
        } else {
            const data = await response.json();
            showToast(data.error || '删除失败', 'error');
        }
    } catch (error) {
        showToast('删除失败', 'error');
    }
}

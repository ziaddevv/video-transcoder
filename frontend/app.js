const API_URL = 'http://localhost:3000';
const MINIO_URL = 'http://localhost:9005';

let selectedFile = null;
let pollInterval = null;

const dropZone = document.getElementById('dropZone');
const fileInput = document.getElementById('fileInput');
const fileInfo = document.getElementById('fileInfo');
const uploadBtn = document.getElementById('uploadBtn');
const refreshBtn = document.getElementById('refreshBtn');
const jobsList = document.getElementById('jobsList');
const playerSection = document.getElementById('playerSection');
const videoPlayer = document.getElementById('videoPlayer');
const qualitySelect = document.getElementById('qualitySelect');
const toast = document.getElementById('toast');

dropZone.addEventListener('click', () => fileInput.click());
dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('dragover');
});
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('dragover');
    handleFile(e.dataTransfer.files[0]);
});
fileInput.addEventListener('change', (e) => handleFile(e.target.files[0]));
uploadBtn.addEventListener('click', uploadAndTranscode);
refreshBtn.addEventListener('click', fetchJobs);

function handleFile(file) {
    if (!file || !file.type.startsWith('video/')) {
        showToast('Please select a valid video file', 'error');
        return;
    }
    selectedFile = file;
    fileInfo.textContent = `${file.name} (${formatBytes(file.size)})`;
    fileInfo.classList.add('visible');
    uploadBtn.disabled = false;
}

async function uploadAndTranscode() {
    if (!selectedFile) return;

    const btnText = uploadBtn.querySelector('.btn-text');
    const btnLoader = uploadBtn.querySelector('.btn-loader');

    btnText.textContent = 'Getting upload URL...';
    btnLoader.hidden = false;
    uploadBtn.disabled = true;

    try {
        const presignRes = await fetch(`${API_URL}/upload`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                fileName: selectedFile.name,
                fileType: selectedFile.type
            })
        });

        if (!presignRes.ok) {
            const err = await presignRes.json();
            throw new Error(err.message || 'Failed to get upload URL');
        }

        const { uploadUrl, fileName } = await presignRes.json();

        btnText.textContent = 'Uploading to storage...';

        await fetch(uploadUrl, {
            method: 'PUT',
            body: selectedFile,
            headers: { 'Content-Type': selectedFile.type }
        });

        btnText.textContent = 'Starting transcode...';

        const transcodeRes = await fetch(`${API_URL}/upload/transcode`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fileName })
        });

        const { jobId } = await transcodeRes.json();

        showToast(`Transcoding started! Job ID: ${jobId}`, 'success');

        selectedFile = null;
        fileInfo.classList.remove('visible');
        fileInput.value = '';

        fetchJobs();
        startPolling();

    } catch (error) {
        showToast(error.message, 'error');
    } finally {
        btnText.textContent = 'Upload & Transcode';
        btnLoader.hidden = true;
        uploadBtn.disabled = !selectedFile;
    }
}

async function fetchJobs() {
    try {
        const res = await fetch(`${API_URL}/upload/jobs`);
        const jobs = await res.json();
        renderJobs(jobs);
    } catch (error) {
        console.error('Failed to fetch jobs:', error);
    }
}

function renderJobs(jobs) {
    if (!jobs.length) {
        jobsList.innerHTML = '<div class="empty-state">No jobs yet. Upload a video to get started!</div>';
        return;
    }

    jobs.sort((a, b) => b.timestamp - a.timestamp);

    jobsList.innerHTML = jobs.map(job => `
    <div class="job-card" data-id="${job.id}">
      <div class="job-info">
        <div class="job-name">${job.data.fileName}</div>
        <div class="job-meta">Job #${job.id} • ${formatTime(job.timestamp)}</div>
      </div>
      <div class="job-progress">
        <div class="progress-bar">
          <div class="progress-fill" style="width: ${job.progress}%"></div>
        </div>
        <div class="progress-text">${job.progress}%</div>
      </div>
      <span class="job-status status-${job.status}">${job.status}</span>
      <div class="job-actions">
        ${job.status === 'completed' ?
            `<button class="btn-icon play" onclick="playVideo('${job.data.fileName.split('.')[0]}')" title="Play">▶️</button>` : ''}
        <button class="btn-icon delete" onclick="deleteJob('${job.id}')" title="Delete">🗑️</button>
      </div>
    </div>
  `).join('');
}

async function deleteJob(jobId) {
    try {
        await fetch(`${API_URL}/upload/jobs/${jobId}`, { method: 'DELETE' });
        showToast('Job deleted', 'success');
        fetchJobs();
    } catch (error) {
        showToast('Failed to delete job', 'error');
    }
}

function playVideo(baseName) {
    const masterUrl = `${MINIO_URL}/videos/${baseName}/master.m3u8`;

    playerSection.hidden = false;
    playerSection.scrollIntoView({ behavior: 'smooth' });

    if (Hls.isSupported()) {
        const hls = new Hls();
        hls.loadSource(masterUrl);
        hls.attachMedia(videoPlayer);

        hls.on(Hls.Events.MANIFEST_PARSED, () => {
            qualitySelect.innerHTML = hls.levels.map((level, i) =>
                `<option value="${i}">${level.height}p</option>`
            ).join('');

            qualitySelect.onchange = () => {
                hls.currentLevel = parseInt(qualitySelect.value);
            };

            videoPlayer.play();
        });
    } else if (videoPlayer.canPlayType('application/vnd.apple.mpegurl')) {
        videoPlayer.src = masterUrl;
        videoPlayer.play();
    }
}

function startPolling() {
    if (pollInterval) clearInterval(pollInterval);
    pollInterval = setInterval(async () => {
        const res = await fetch(`${API_URL}/upload/jobs`);
        const jobs = await res.json();
        renderJobs(jobs);

        const hasActive = jobs.some(j => j.status === 'active' || j.status === 'waiting');
        if (!hasActive) {
            clearInterval(pollInterval);
            pollInterval = null;
        }
    }, 2000);
}

function showToast(message, type = '') {
    toast.textContent = message;
    toast.className = `toast show ${type}`;
    setTimeout(() => toast.classList.remove('show'), 3000);
}

function formatBytes(bytes) {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

function formatTime(timestamp) {
    return new Date(timestamp).toLocaleString();
}

fetchJobs();

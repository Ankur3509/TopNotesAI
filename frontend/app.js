let currentJobId = null;
let statusCheckInterval = null;
let failedAttempts = 0;

document.getElementById('generate-btn').addEventListener('click', async () => {
    const urlInput = document.getElementById('youtube-url');
    const generateBtn = document.getElementById('generate-btn');
    const loader = document.getElementById('loader');
    const statusContainer = document.getElementById('status-container');
    const statusText = document.getElementById('status-text');
    const errorContainer = document.getElementById('error-container');

    const youtubeUrl = urlInput.value.trim();

    // Validation
    if (!youtubeUrl) {
        showError("Please enter a YouTube URL.");
        return;
    }

    if (!youtubeUrl.includes('youtube.com') && !youtubeUrl.includes('youtu.be')) {
        showError("Please enter a valid YouTube URL (youtube.com or youtu.be)");
        return;
    }

    // Reset state
    hideError();
    generateBtn.disabled = true;
    loader.classList.remove('hidden');
    statusContainer.classList.remove('hidden');
    statusText.innerText = "Starting your request...";
    failedAttempts = 0;

    try {
        // Step 1: Start the job
        const response = await fetch('/api/generate-notes', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ youtubeUrl })
        });

        if (!response.ok) {
            const err = await response.json();

            if (response.status === 429) {
                throw new Error('Server is busy. Please try again in a minute.');
            }

            throw new Error(err.error || 'Failed to start job');
        }

        const { jobId } = await response.json();
        currentJobId = jobId;

        statusText.innerText = "Job started! Processing your video...";

        // Step 2: Poll for status updates
        statusCheckInterval = setInterval(async () => {
            try {
                const statusResponse = await fetch(`/api/status/${jobId}`);

                if (!statusResponse.ok) {
                    if (statusResponse.status === 404) {
                        throw new Error('Job not found. It may have expired.');
                    }
                    throw new Error('Failed to check status');
                }

                const jobStatus = await statusResponse.json();

                // Update UI with current stage and progress
                statusText.innerText = `${jobStatus.stage} (${jobStatus.progress}%)`;

                // Reset failed attempts on successful status check
                failedAttempts = 0;

                // Check if job is complete
                if (jobStatus.status === 'complete') {
                    clearInterval(statusCheckInterval);
                    statusText.innerText = "Opening your notes...";

                    // Redirect to preview page
                    window.location.href = `/preview.html?jobId=${jobId}`;

                } else if (jobStatus.status === 'failed') {
                    clearInterval(statusCheckInterval);
                    throw new Error(jobStatus.error || 'Processing failed. Please try again.');
                }

            } catch (error) {
                failedAttempts++;

                // Allow up to 3 failed status checks before giving up
                if (failedAttempts >= 3) {
                    clearInterval(statusCheckInterval);
                    showError(error.message || 'Connection lost. Please refresh and try again.');
                    generateBtn.disabled = false;
                    loader.classList.add('hidden');
                }
            }
        }, 3000); // Check status every 3 seconds (free-tier friendly)

    } catch (error) {
        console.error('Error:', error);
        showError(error.message || 'An unexpected error occurred. Please try again.');
        generateBtn.disabled = false;
        loader.classList.add('hidden');

        if (statusCheckInterval) {
            clearInterval(statusCheckInterval);
        }
    }
});

function showError(msg) {
    const errorContainer = document.getElementById('error-container');
    errorContainer.innerText = `❌ ${msg}`;
    errorContainer.classList.remove('hidden');
}

function hideError() {
    const errorContainer = document.getElementById('error-container');
    errorContainer.classList.add('hidden');
}

// Cleanup on page unload
window.addEventListener('beforeunload', () => {
    if (statusCheckInterval) {
        clearInterval(statusCheckInterval);
    }
});

const urlParams = new URLSearchParams(window.location.search);
const jobId = urlParams.get('jobId');

let notesData = null;

async function loadNotes() {
    if (!jobId) {
        showError('No job ID provided');
        return;
    }

    try {
        const response = await fetch(`/api/notes/${jobId}`);

        if (!response.ok) {
            const error = await response.json();
            throw new Error(error.error || 'Failed to load notes');
        }

        notesData = await response.json();
        renderNotes(notesData);

    } catch (error) {
        console.error('Error loading notes:', error);
        showError(error.message);
    }
}

function renderNotes(data) {
    document.getElementById('loading').classList.add('hidden');
    document.getElementById('notes-content').classList.remove('hidden');

    // Metadata
    document.getElementById('video-title').textContent =
        `${data.metadata.videoTitle} • ${data.metadata.channel} • ${data.metadata.duration}`;

    // Quick Reference (new format) or Cheat Sheet (old format)
    const quickRef = data.quickReference || data.cheatSheet;
    if (quickRef) {
        document.getElementById('main-concept').textContent =
            quickRef.mainConcept || quickRef.goldenRule || 'No main concept provided';

        const formulasList = document.getElementById('key-formulas');
        formulasList.innerHTML = (quickRef.keyFormulas || [])
            .map(f => `<li>${f}</li>`)
            .join('');

        const pointsList = document.getElementById('important-points');
        pointsList.innerHTML = (quickRef.importantPoints || quickRef.examQuestions || [])
            .map(p => `<li>${p}</li>`)
            .join('');
    }

    // Sections
    const sectionsContainer = document.getElementById('sections');
    sectionsContainer.innerHTML = data.sections.map((section, index) => {
        const sideNotes = section.sideNotes || section.marginNotes || [];
        const diagram = section.diagram || (section.diagramId && data.diagrams ?
            data.diagrams.find(d => d.id === section.diagramId) : null);

        return `
        <div class="section-card rounded-2xl p-6">
            <div class="grid grid-cols-1 lg:grid-cols-${diagram ? '2' : '4'} gap-6">
                ${!diagram ? `
                <!-- Side Notes -->
                <div class="lg:col-span-1 handwriting text-lg text-slate-400 space-y-2">
                    ${sideNotes.map(note => `<p>💡 ${note}</p>`).join('')}
                </div>
                ` : ''}
                
                <!-- Main Content -->
                <div class="${diagram ? 'lg:col-span-1' : 'lg:col-span-3'}">
                    <h3 class="text-2xl font-bold mb-4 text-blue-400">${section.heading}</h3>
                    <div class="space-y-3">
                        ${section.content.map(item => renderContent(item)).join('')}
                    </div>
                    ${!diagram && sideNotes.length > 0 ? `
                    <div class="mt-4 lg:hidden handwriting text-slate-400 space-y-2">
                        ${sideNotes.map(note => `<p>💡 ${note}</p>`).join('')}
                    </div>
                    ` : ''}
                </div>
                
                ${diagram ? `
                <!-- Diagram Beside Content -->
                <div class="lg:col-span-1">
                    ${renderDiagram(diagram)}
                </div>
                ` : ''}
            </div>
        </div>
    `}).join('');
}

function renderContent(item) {
    let className = '';
    if (item.emphasis === 'underline') className = 'emphasis-underline';
    if (item.emphasis === 'circle') className = 'emphasis-circle';
    if (item.emphasis === 'bold') className = 'emphasis-bold';

    if (item.type === 'formula') {
        return `<div class="formula-box rounded-lg">${item.text}</div>`;
    }

    if (item.type === 'example') {
        return `<div class="example-box rounded-lg"><strong>Example:</strong> ${item.text}</div>`;
    }

    if (item.type === 'callout') {
        return `<div class="example-box rounded-lg">${item.text}</div>`;
    }

    return `<p class="${className}">${item.text}</p>`;
}

function renderDiagram(diagram) {
    if (diagram.svgContent) {
        return `
            <div class="diagram-container">
                <p class="text-sm font-semibold text-slate-800 mb-2">${diagram.title || diagram.description}</p>
                ${diagram.svgContent}
            </div>
        `;
    }
    return '';
}

function showError(message) {
    document.getElementById('loading').classList.add('hidden');
    document.getElementById('error').classList.remove('hidden');
    document.getElementById('error-message').textContent = message;
}

function downloadJSON() {
    if (!notesData) {
        alert('Notes not loaded yet');
        return;
    }

    window.location.href = `/api/download/${jobId}`;
}

// Load notes on page load
loadNotes();

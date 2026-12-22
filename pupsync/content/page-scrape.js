/**
 * Shared schedule DOM reader for the injected and automatic scans.
 * Requires constants.js + utils.js loaded in the same isolated world first.
 */
(function () {
  if (typeof globalThis.__PUPSYNC_SCRAPE_DOM__ === 'function') return;

  const MARKERS = ['Subject Code', 'Description', 'Schedule'];

  function norm(text) {
    return (text || '').replace(/\s+/g, ' ').trim();
  }

  function collectTables(root = document) {
    const tables = [];
    const visit = (node) => {
      if (!node) return;
      if (node.querySelectorAll) {
        tables.push(...node.querySelectorAll('table'));
      }
      const children =
        node.querySelectorAll?.(':scope *') || node.children || [];
      for (const el of children) {
        if (el.shadowRoot) visit(el.shadowRoot);
      }
    };
    visit(root);
    return tables;
  }

  function findTable(tables) {
    for (const table of tables) {
      const rows = [...table.rows];
      for (let i = 0; i < rows.length; i++) {
        const headers = [...rows[i].cells].map((cell) => norm(cell.textContent));
        const indices = MARKERS.map((name) => colIndex(headers, name));
        if (!indices.includes(-1) && new Set(indices).size === MARKERS.length) {
          return { rows, headers, headerRowIndex: i };
        }
      }
    }
    return null;
  }

  function colIndex(headers, name) {
    const lower = name.toLowerCase();
    return headers.findIndex((h) => h.toLowerCase().includes(lower));
  }

  function parseSubjects({ rows, headers, headerRowIndex }) {
    const idxCode = colIndex(headers, 'Subject Code');
    const idxDesc = colIndex(headers, 'Description');
    const idxLec = colIndex(headers, 'Lec');
    const idxLab = colIndex(headers, 'Lab');
    const idxUnit = colIndex(headers, 'Unit');
    const idxSchedule = colIndex(headers, 'Schedule');
    const subjects = [];
    let previous = null;
    let incomplete = false;

    for (const row of rows.slice(headerRowIndex + 1)) {
      const cells = [...row.cells].map((cell) => norm(cell.textContent));
      const first = cells.find((cell) => cell && !/^(?:[0-9]+|#)$/.test(cell)) || '';
      if (/^Faculty:/i.test(first)) {
        const match = cells.join(' ').match(/Faculty: *(.*)/i);
        if (previous && match?.[1].trim()) previous.faculty = match[1].trim();
        continue;
      }
      if (!first || /^No records found[.]?$/i.test(first)) continue;
      const subjectCode = cells[idxCode];
      if (!subjectCode || subjectCode === '#') {
        incomplete = true;
        continue;
      }
      if (/^Subject Code$/i.test(subjectCode)) continue;

      const { scheduleOnly, faculty } = PUPUtils.splitScheduleCell(cells[idxSchedule]);
      const lecH = cells[idxLec] || '';
      const labH = cells[idxLab] || '';
      const description = cells[idxDesc] || '';
      const parsed = PUPUtils.parseScheduleWithHours(scheduleOnly, lecH, labH);
      previous = {
        subjectCode,
        description,
        lectureHours: lecH,
        labHours: labH,
        units: cells[idxUnit] || '',
        section: parsed.section,
        daysPart: parsed.daysPart,
        days: parsed.days,
        meetings: parsed.meetings || [],
        lectureTime: parsed.lectureTime,
        labTime: parsed.labTime,
        faculty,
        rawSchedule: scheduleOnly,
        parseError: parsed.parseError || (!description ? 'Missing subject description' : null),
        excluded: false
      };
      subjects.push(previous);
    }
    return { subjects, incomplete };
  }

  globalThis.__PUPSYNC_SCRAPE_DOM__ = function scrapeDom() {
    const tables = collectTables();
    const byId = document.getElementById('Subject');
    if (byId?.tagName === 'TABLE') {
      const index = tables.indexOf(byId);
      if (index >= 0) tables.splice(index, 1);
      tables.unshift(byId);
    }
    const termHeader = PUPUtils.findTermOnPage(document);
    const term = typeof SemesterConfig !== 'undefined' ? PUPUtils.buildTermInfo(termHeader) : null;
    const termHeadingFound = /\bSchool\s+Year\b/i.test(document.body?.innerText || '');
    const context = { termHeader, term, termHeadingFound, tableCount: tables.length };
    const found = findTable(tables);
    if (!found) {
      const error = byId?.tagName === 'TABLE' ? 'Incomplete schedule rows' : 'Schedule table not found';
      return { ...context, ok: false, subjects: [], error };
    }
    const { subjects, incomplete } = parseSubjects(found);
    if (incomplete) {
      return { ...context, ok: false, subjects, error: 'Incomplete schedule rows' };
    }
    if (!subjects.length) {
      return { ...context, ok: false, subjects, error: 'No enlisted subjects yet' };
    }
    return { ...context, ok: true, subjects, error: null };
  };
})();

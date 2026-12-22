/**
 * Loads academic-calendar.csv and resolves semester start/end dates.
 */
var SemesterConfig = globalThis.SemesterConfig;
if (!SemesterConfig) {
  SemesterConfig = {
  overrides: new Map(),
  rules: new Map(),
  noClassData: null,
  loaded: false,
  loadError: null,

  normalizeSemester(name) {
    return String(name || '')
      .trim()
      .replace(/\s+semester$/i, '')
      .toLowerCase();
  },

  key(schoolYearCode, semester) {
    return `${schoolYearCode}|${this.normalizeSemester(semester)}`;
  },

  parseCsvLine(line) {
    const parts = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
        continue;
      }
      if (ch === ',' && !inQuotes) {
        parts.push(cur.trim());
        cur = '';
        continue;
      }
      cur += ch;
    }
    parts.push(cur.trim());
    return parts;
  },

  parseCsv(text) {
    this.overrides.clear();
    this.rules.clear();
    const lines = text.split(/\r?\n/);
    let headers = null;
    let invalidRows = 0;

    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;

      const cols = this.parseCsvLine(line);
      if (!headers) {
        headers = cols.map((h) => h.toLowerCase());
        if (!['school_year_code', 'semester', 'start_date', 'end_date']
          .every((name) => headers.includes(name))) {
          throw new Error('Invalid academic-calendar.csv header');
        }
        continue;
      }

      const row = {};
      headers.forEach((h, i) => {
        row[h] = cols[i] || '';
      });

      const code = row.school_year_code;
      const semester = row.semester;
      if (!this.builtinRule(this.normalizeSemester(semester))) {
        invalidRows++;
        continue;
      }

      const startDate = row.start_date || '';
      const endDate = row.end_date || '';

      if (startDate || endDate) {
        if (!this.resolveYears(code) || !PUPUtils.isValidDateRange(startDate, endDate)) {
          invalidRows++;
          continue;
        }
        this.overrides.set(this.key(code, semester), {
          startDate,
          endDate,
          source: 'csv-override',
          notes: row.notes || ''
        });
        continue;
      }

      const rule = {
        startMonth: Number(row.start_month),
        startDay: Number(row.start_day),
        endMonth: Number(row.end_month),
        endDay: Number(row.end_day),
        syYearPart: (row.sy_year_part || 'start').toLowerCase(),
        source: 'csv-rule',
        notes: row.notes || ''
      };
      if (code !== '*' || !['start', 'end'].includes(rule.syYearPart) ||
          !this.applyRule(rule, { startYear: 2000, endYear: 2000 })) {
        invalidRows++;
        continue;
      }
      this.rules.set(this.normalizeSemester(semester), rule);
    }
    if (!headers) throw new Error('Missing academic-calendar.csv header');
    this.loadError = invalidRows ? 'Invalid academic-calendar.csv dates skipped' : null;
  },

  calendarCsvUrl() {
    try {
      if (typeof chrome === 'undefined' || !chrome.runtime?.getURL) return null;
      const id = chrome.runtime.id;
      if (!id) return null;
      const url = chrome.runtime.getURL('config/academic-calendar.csv');
      if (!url || url.includes('invalid')) return null;
      return url;
    } catch {
      return null;
    }
  },

  noClassJsonUrl() {
    try {
      if (typeof chrome === 'undefined' || !chrome.runtime?.getURL) return null;
      const id = chrome.runtime.id;
      if (!id) return null;
      const url = chrome.runtime.getURL('config/no-class-dates.json');
      if (!url || url.includes('invalid')) return null;
      return url;
    } catch {
      return null;
    }
  },

  fetchCsvViaBackground() {
    return new Promise((resolve, reject) => {
      if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
        reject(new Error('chrome.runtime unavailable'));
        return;
      }
      chrome.runtime.sendMessage(
        { type: PUPSYNC.MESSAGE_TYPES.GET_ACADEMIC_CSV },
        (response) => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
            return;
          }
          if (response?.text) resolve(response.text);
          else reject(new Error(response?.error || 'No CSV from background'));
        }
      );
    });
  },

  fetchNoClassViaBackground() {
    return new Promise((resolve, reject) => {
      if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
        reject(new Error('chrome.runtime unavailable'));
        return;
      }
      chrome.runtime.sendMessage(
        { type: PUPSYNC.MESSAGE_TYPES.GET_NO_CLASS_JSON },
        (response) => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
            return;
          }
          if (response?.text) resolve(response.text);
          else reject(new Error(response?.error || 'No no-class JSON from background'));
        }
      );
    });
  },

  async fetchCsvText() {
    const url = this.calendarCsvUrl();
    if (url) {
      try {
        const res = await fetch(url);
        if (res.ok) return res.text();
      } catch {
        /* fall through to background */
      }
    }
    return this.fetchCsvViaBackground();
  },

  async fetchNoClassText() {
    const url = this.noClassJsonUrl();
    if (url) {
      try {
        const res = await fetch(url);
        if (res.ok) return res.text();
      } catch {
        /* fall through to background */
      }
    }
    return this.fetchNoClassViaBackground();
  },

  /**
   * Expand holidays + vacation/exam ranges into sorted unique YYYY-MM-DD strings.
   */
  flattenTermBlock(block) {
    const dates = new Set();
    if (!block || typeof block !== 'object') return [];

    for (const h of Array.isArray(block.holidays) ? block.holidays : []) {
      if (PUPUtils.parseCivilDate(h?.date)) dates.add(h.date);
    }

    const ranges = [block.vacations, block.exams].flatMap((list) =>
      Array.isArray(list) ? list : []
    );
    for (const r of ranges) {
      if (!PUPUtils.isValidDateRange(r?.start, r?.end)) continue;
      const cur = PUPUtils.parseCivilDate(r.start);
      const end = PUPUtils.parseCivilDate(r.end);
      while (cur <= end) {
        dates.add(cur.toISOString().slice(0, 10));
        cur.setUTCDate(cur.getUTCDate() + 1);
      }
    }

    return [...dates].sort();
  },

  lookupNoClassDates(schoolYearCode, semester) {
    const sy = this.noClassData?.[String(schoolYearCode || '')];
    if (!sy || typeof sy !== 'object') return [];
    const norm = this.normalizeSemester(semester);
    for (const [key, block] of Object.entries(sy)) {
      if (this.normalizeSemester(key) === norm) {
        return this.flattenTermBlock(block);
      }
    }
    return [];
  },

  async load() {
    if (this.loaded) return;
    try {
      const text = await this.fetchCsvText();
      this.parseCsv(text);
      if (this.loadError) console.warn('[PUPSync]', this.loadError);
    } catch (err) {
      this.loadError = err.message;
      console.warn('[PUPSync] academic-calendar.csv not loaded:', err.message);
    }

    try {
      const jsonText = await this.fetchNoClassText();
      this.noClassData = JSON.parse(jsonText);
    } catch (err) {
      this.noClassData = {};
      console.warn('[PUPSync] no-class-dates.json not loaded:', err.message);
    }

    this.loaded = true;
  },

  resolveYears(schoolYearCode) {
    const s = String(schoolYearCode || '');
    if (!/^\d{4}$/.test(s)) return null;
    const y1 = 2000 + parseInt(s.slice(0, 2), 10);
    const y2 = 2000 + parseInt(s.slice(2, 4), 10);
    return {
      startYear: Math.min(y1, y2),
      endYear: Math.max(y1, y2),
      label: `SY ${s} (${Math.min(y1, y2)}–${Math.max(y1, y2)})`
    };
  },

  applyRule(rule, years) {
    const year =
      rule.syYearPart === 'end' ? years.endYear : years.startYear;
    const date = (month, day) =>
      `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const firstMonday = PUPUtils.firstOccurrenceDate(date(rule.startMonth, rule.startDay), 'Monday');
    const startDate = firstMonday?.toISOString().slice(0, 10);
    const endDate = date(rule.endMonth, rule.endDay);
    if (!PUPUtils.isValidDateRange(startDate, endDate)) return null;
    return {
      startDate,
      endDate,
      source: rule.source
    };
  },

  /** Built-in rules if CSV missing or incomplete */
  builtinRule(semesterNorm) {
    const builtin = {
      first: {
        startMonth: 8,
        startDay: 1,
        endMonth: 12,
        endDay: 20,
        syYearPart: 'start',
        source: 'builtin'
      },
      second: {
        startMonth: 1,
        startDay: 1,
        endMonth: 5,
        endDay: 31,
        syYearPart: 'end',
        source: 'builtin'
      },
      summer: {
        startMonth: 6,
        startDay: 1,
        endMonth: 7,
        endDay: 31,
        syYearPart: 'end',
        source: 'builtin'
      },
      midyear: {
        startMonth: 6,
        startDay: 1,
        endMonth: 7,
        endDay: 31,
        syYearPart: 'end',
        source: 'builtin'
      },
      third: {
        startMonth: 6,
        startDay: 1,
        endMonth: 6,
        endDay: 30,
        syYearPart: 'end',
        source: 'builtin'
      }
    };
    return Object.hasOwn(builtin, semesterNorm) ? builtin[semesterNorm] : null;
  },

  lookup(schoolYearCode, semester) {
    const years = this.resolveYears(schoolYearCode);
    if (!years || typeof semester !== 'string') return null;

    const semNorm = this.normalizeSemester(semester);
    const semName = semester.replace(/\s*semester\s*/i, '').trim() || semester;

    const override = this.overrides.get(this.key(schoolYearCode, semester));
    let dates;
    if (override) {
      dates = {
        startDate: override.startDate,
        endDate: override.endDate,
        source: override.source
      };
    } else {
      const rule = this.rules.get(semNorm);
      if (rule) dates = this.applyRule(rule, years);
      if (!dates) {
        const fallback = this.builtinRule(semNorm);
        if (!fallback) return null;
        dates = this.applyRule(fallback, years);
      }
    }

    return {
      schoolYearCode,
      semester,
      displayLabel: `${years.label} · ${semName} Semester`,
      shortLabel: `SY ${schoolYearCode} · ${semName}`,
      semesterStart: dates.startDate,
      semesterEnd: dates.endDate,
      startYear: years.startYear,
      endYear: years.endYear,
      dateSource: dates.source
    };
  },

  buildTermInfo(termHeader) {
    if (!termHeader?.schoolYearCode) return null;
    return this.lookup(termHeader.schoolYearCode, termHeader.semester);
  }
  };
  globalThis.SemesterConfig = SemesterConfig;
}

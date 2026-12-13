/**
 * Dynamic Exercise Generator Engine (No Hard-Coded Questions)
 * Generates fresh P1 English Dictation exercises on the fly from any raw word list.
 */
(function (global) {
  'use strict';

  const ALPHABET = 'abcdefghijklmnopqrstuvwxyz';
  const VOWELS = 'aeiou';
  const CONSONANTS = 'bcdfghjklmnpqrstvwxyz';

  function shuffle(list) {
    const arr = list.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function normalizeWord(word) {
    return String(word || '').trim();
  }

  /**
   * Pick smart distractor letters that aren't overly confusing for P1.
   */
  function pickDistractorLetters(targetWord, count) {
    const lower = targetWord.toLowerCase().replace(/[^a-z]/g, '');
    const used = new Set(lower.split(''));
    const pool = [];
    for (const ch of ALPHABET) {
      if (!used.has(ch)) pool.push(ch);
    }
    const chosen = shuffle(pool).slice(0, count);
    if (chosen.length < count) {
      const fallback = shuffle((VOWELS + CONSONANTS).split('')).slice(0, count - chosen.length);
      return chosen.concat(fallback);
    }
    return chosen;
  }

  /**
   * Build Letter Tiles exercise (touch-first spelling for P1 iPad).
   */
  function buildTilesQuestion(item) {
    const clean = normalizeWord(item.word);
    const letters = clean.split('');
    const alphaCount = letters.filter((ch) => /[a-zA-Z]/.test(ch)).length;
    const distractorCount = alphaCount <= 4 ? 2 : 3;
    const distractors = pickDistractorLetters(clean, distractorCount);

    const tileChars = [];
    letters.forEach((ch) => {
      if (ch !== ' ') tileChars.push(ch.toLowerCase());
    });
    distractors.forEach((d) => tileChars.push(d));

    const tiles = shuffle(tileChars).map((char, idx) => ({
      id: 't_' + idx + '_' + Math.random().toString(36).slice(2, 6),
      char: char,
      used: false
    }));

    return {
      mode: 'tiles',
      modeLabel: '字母拼拼樂',
      item: item,
      target: clean,
      tiles: tiles
    };
  }

  /**
   * Build Missing Letters exercise (dynamically hides ~40% of letters each time).
   */
  function buildMissingQuestion(item) {
    const clean = normalizeWord(item.word);
    const chars = clean.split('');
    const letterIndices = [];
    chars.forEach((ch, idx) => {
      if (/[a-zA-Z]/.test(ch)) letterIndices.push(idx);
    });

    const hideCount = Math.max(1, Math.min(letterIndices.length - 1, Math.round(letterIndices.length * 0.45)));
    const hiddenSet = new Set(shuffle(letterIndices).slice(0, hideCount));

    const missingChars = [];
    const template = chars.map((ch, idx) => {
      if (hiddenSet.has(idx)) {
        missingChars.push(ch.toLowerCase());
        return { index: idx, char: ch, given: false };
      }
      return { index: idx, char: ch, given: true };
    });

    const distractors = pickDistractorLetters(clean, Math.max(2, 4 - missingChars.length));
    const tiles = shuffle(missingChars.concat(distractors)).map((char, idx) => ({
      id: 'm_' + idx + '_' + Math.random().toString(36).slice(2, 6),
      char: char,
      used: false
    }));

    return {
      mode: 'missing',
      modeLabel: '漏字填空',
      item: item,
      target: clean,
      template: template,
      tiles: tiles
    };
  }

  /**
   * Build Listen & Pick exercise (4 choices dynamically drawn from syllabus).
   */
  function buildListenPickQuestion(item, allWords) {
    const targetLower = normalizeWord(item.word).toLowerCase();
    const others = allWords.filter(
      (w) => normalizeWord(w.word).toLowerCase() !== targetLower
    );

    // Prefer words of similar length so P1 practices listening rather than guessing by length
    const sorted = shuffle(others).sort((a, b) => {
      const diffA = Math.abs(a.word.length - item.word.length);
      const diffB = Math.abs(b.word.length - item.word.length);
      return diffA - diffB;
    });

    const distractors = sorted.slice(0, 3);
    const choices = shuffle([item].concat(distractors));

    return {
      mode: 'listen',
      modeLabel: '聽音揀字',
      item: item,
      target: normalizeWord(item.word),
      choices: choices
    };
  }

  /**
   * Build Full Dictation exercise (keyboard typing or paper dictation self-check).
   */
  function buildDictationQuestion(item) {
    return {
      mode: 'dictation',
      modeLabel: '真實默書',
      item: item,
      target: normalizeWord(item.word)
    };
  }

  /**
   * Generate a full dynamic session from any word list.
   * @param {Array} sourceWords - Words to practice in this round
   * @param {Array} allSyllabusWords - Full word pool for smart distractors
   * @param {Object} options - { mode: 'mixed'|'tiles'|'missing'|'listen'|'dictation', count: number }
   */
  function generateSession(sourceWords, allSyllabusWords, options) {
    const opts = options || {};
    const mode = opts.mode || 'mixed';
    const limit = opts.count && opts.count > 0 ? Math.min(opts.count, sourceWords.length) : sourceWords.length;
    const selected = shuffle(sourceWords).slice(0, limit);
    const pool = allSyllabusWords && allSyllabusWords.length >= 4 ? allSyllabusWords : sourceWords;

    const mixedModes = ['tiles', 'missing', 'listen'];

    return selected.map((item, idx) => {
      let chosenMode = mode;
      if (mode === 'mixed') {
        chosenMode = mixedModes[idx % mixedModes.length];
        if (chosenMode === 'listen' && pool.length < 3) {
          chosenMode = 'tiles';
        }
      }
      if (chosenMode === 'missing') return buildMissingQuestion(item);
      if (chosenMode === 'listen') return buildListenPickQuestion(item, pool);
      if (chosenMode === 'dictation') return buildDictationQuestion(item);
      return buildTilesQuestion(item);
    });
  }

  /**
   * Parse plain text syllabus pasted by parents.
   * Supports:
   *   apple
   *   apple | 蘋果
   *   apple | 蘋果 | I eat an apple. | ap-ple
   */
  function parseQuickText(rawText) {
    const lines = String(rawText || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const words = [];
    const seen = new Set();
    lines.forEach((line) => {
      const parts = line.split(/[|,，\t]/).map((p) => p.trim());
      const word = parts[0];
      if (!word) return;
      const key = word.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      words.push({
        word: word,
        hint: parts[1] || '',
        sentence: parts[2] || '',
        phonics: parts[3] || ''
      });
    });
    return words;
  }

  /**
   * Speech synthesis helper (Web Speech API)
   */
  const SpeechHelper = {
    speak: function (text, accent, rate) {
      if (!text || typeof window === 'undefined' || !('speechSynthesis' in window)) {
        return false;
      }
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = accent || 'en-GB';
        utter.rate = typeof rate === 'number' ? rate : 0.9;
        utter.pitch = 1.05;

        const voices = window.speechSynthesis.getVoices() || [];
        const preferred =
          voices.find((v) => v.lang && v.lang.toLowerCase() === utter.lang.toLowerCase()) ||
          voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('en'));
        if (preferred) utter.voice = preferred;

        window.speechSynthesis.speak(utter);
        return true;
      } catch (e) {
        return false;
      }
    }
  };

  /**
   * Gentle Web Audio API sound effects (no external audio files needed)
   */
  const SoundFX = {
    ctx: null,
    muted: false,
    _ensureCtx: function () {
      if (this.muted) return null;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!this.ctx) this.ctx = new AudioCtx();
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(function () {});
      }
      return this.ctx;
    },
    playCorrect: function () {
      const ctx = this._ensureCtx();
      if (!ctx) return;
      const now = ctx.currentTime;
      [523.25, 659.25, 783.99].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + i * 0.08);
        gain.gain.setValueAtTime(0.14, now + i * 0.08);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.08 + 0.24);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.08);
        osc.stop(now + i * 0.08 + 0.25);
      });
    },
    playWrong: function () {
      const ctx = this._ensureCtx();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.exponentialRampToValueAtTime(180, now + 0.18);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.22);
    },
    playTap: function () {
      const ctx = this._ensureCtx();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(440, now);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.07);
    }
  };

  global.DictationEngine = {
    generateSession: generateSession,
    parseQuickText: parseQuickText,
    SpeechHelper: SpeechHelper,
    SoundFX: SoundFX
  };
})(window);

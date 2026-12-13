/**
 * Dynamic Exercise Generator Engine (No Hard-Coded Questions)
 * Generates fresh P1 English Dictation exercises on the fly from any raw word list,
 * with bilingual English (en-GB/en-US) and Cantonese (zh-HK) speech support.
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

  function buildTilesQuestion(item) {
    const clean = normalizeWord(item.word);
    const letters = clean.split('');
    const alphaCount = letters.filter((ch) => /[a-zA-Z]/.test(ch)).length;
    const distractorCount = alphaCount <= 5 ? 2 : alphaCount <= 9 ? 3 : 2;
    const distractors = pickDistractorLetters(clean, distractorCount);

    const tileChars = [];
    letters.forEach((ch) => {
      if (ch !== ' ') tileChars.push(ch);
    });
    distractors.forEach((d) => tileChars.push(d));

    const tiles = shuffle(tileChars).map((char, idx) => ({
      id: 't_' + idx + '_' + Math.random().toString(36).slice(2, 6),
      char: char,
      used: false
    }));

    return {
      mode: 'tiles',
      modeLabel: '🧩 字母拼拼樂',
      item: item,
      target: clean,
      tiles: tiles
    };
  }

  function buildMissingQuestion(item) {
    const clean = normalizeWord(item.word);
    const chars = clean.split('');
    const letterIndices = [];
    chars.forEach((ch, idx) => {
      if (/[a-zA-Z]/.test(ch)) letterIndices.push(idx);
    });

    const hideCount = Math.max(1, Math.min(Math.min(5, letterIndices.length - 1), Math.round(letterIndices.length * 0.4)));
    const hiddenSet = new Set(shuffle(letterIndices).slice(0, hideCount));

    const missingChars = [];
    const template = chars.map((ch, idx) => {
      if (hiddenSet.has(idx)) {
        missingChars.push(ch);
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
      modeLabel: '✏️ 漏字填空',
      item: item,
      target: clean,
      template: template,
      tiles: tiles
    };
  }

  function buildListenPickQuestion(item, allWords) {
    const targetLower = normalizeWord(item.word).toLowerCase();
    const others = allWords.filter(
      (w) => normalizeWord(w.word).toLowerCase() !== targetLower
    );

    const sorted = shuffle(others).sort((a, b) => {
      const diffA = Math.abs(a.word.length - item.word.length);
      const diffB = Math.abs(b.word.length - item.word.length);
      return diffA - diffB;
    });

    const distractors = sorted.slice(0, 3);
    const choices = shuffle([item].concat(distractors));

    return {
      mode: 'listen',
      modeLabel: '👂 聽音揀字',
      item: item,
      target: normalizeWord(item.word),
      choices: choices
    };
  }

  function buildDictationQuestion(item) {
    return {
      mode: 'dictation',
      modeLabel: '📝 真實默書',
      item: item,
      target: normalizeWord(item.word)
    };
  }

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

  const SpeechHelper = {
    speak: function (text, lang, rate) {
      if (!text || typeof window === 'undefined' || !('speechSynthesis' in window)) {
        return false;
      }
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = lang || 'en-GB';
        utter.rate = typeof rate === 'number' ? rate : 0.9;
        utter.pitch = 1.05;

        const voices = window.speechSynthesis.getVoices() || [];
        const targetLang = utter.lang.toLowerCase();
        const prefix = targetLang.split('-')[0];
        const preferred =
          voices.find((v) => v.lang && v.lang.toLowerCase() === targetLang) ||
          voices.find((v) => v.lang && v.lang.toLowerCase().replace('_', '-').startsWith(targetLang)) ||
          voices.find((v) => v.lang && v.lang.toLowerCase().startsWith(prefix));
        if (preferred) utter.voice = preferred;

        window.speechSynthesis.speak(utter);
        return true;
      } catch (e) {
        return false;
      }
    }
  };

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
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + i * 0.07);
        gain.gain.setValueAtTime(0.13, now + i * 0.07);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.07 + 0.24);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.07);
        osc.stop(now + i * 0.07 + 0.25);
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
      osc.frequency.setValueAtTime(460, now);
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

/**
 * P1 Study Hub - Main Application Controller
 * Zero hard-coded exercises: all questions are generated dynamically via DictationEngine.
 * Includes bilingual English + Traditional Chinese (Cantonese voice) learning,
 * combo streaks, sticker rewards, and passage reader for 2nd Term 1st Dictation.
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'p1_study_hub_v2';

  const STICKERS = [
    { stars: 3, icon: '🐝', name: '小蜜蜂' },
    { stars: 6, icon: '🍓', name: '士多啤梨' },
    { stars: 10, icon: '🐱', name: '黃色小貓' },
    { stars: 15, icon: '🦋', name: '靚蝴蝶' },
    { stars: 20, icon: '🪷', name: '公園睡蓮' },
    { stars: 25, icon: '🥪', name: '野餐三文治' },
    { stars: 32, icon: '🌈', name: '彩虹星星' },
    { stars: 40, icon: '👑', name: '默書小冠軍' }
  ];

  const PRAISE = ['好叻呀！', '太犀利啦！', '串字小達人！', '滿分表現！', '做得好好！'];

  const DEFAULT_STATE = {
    activeSubject: 'english',
    selectedUnitId: null,
    mode: 'mixed',
    roundCount: 5,
    accent: 'en-GB',
    autoSpeak: true,
    showChineseByDefault: true,
    muted: false,
    stars: 0,
    mastered: {},
    mistakes: {},
    customUnits: null,
    previewUnitId: null,
    passageUnitId: null
  };

  let state = loadSavedState();
  let syllabus = { units: [] };
  let session = null;
  let activeModalTab = 'quick';
  let pendingResetConfirm = false;
  let toastTimer = null;

  function loadSavedState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return Object.assign({}, DEFAULT_STATE);
      const parsed = JSON.parse(raw);
      return Object.assign({}, DEFAULT_STATE, parsed);
    } catch (e) {
      return Object.assign({}, DEFAULT_STATE);
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      // Ignore storage quota or sandbox restrictions
    }
  }

  function showToast(message, type) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = message;
    el.className =
      'fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-5 py-3 rounded-2xl text-sm font-bold shadow-lg transition-all ' +
      (type === 'error'
        ? 'bg-rose-600 text-white'
        : type === 'success'
        ? 'bg-emerald-600 text-white'
        : 'bg-slate-800 text-white');
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.add('hidden');
    }, 2600);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getUnits() {
    if (Array.isArray(state.customUnits) && state.customUnits.length > 0) {
      return state.customUnits;
    }
    return syllabus.units || [];
  }

  function getAllWords() {
    const units = getUnits();
    const map = new Map();
    units.forEach(function (u) {
      (u.words || []).forEach(function (w) {
        const key = String(w.word || '').trim().toLowerCase();
        if (key && !map.has(key)) map.set(key, w);
      });
    });
    return Array.from(map.values());
  }

  function getMistakeWords() {
    const all = getAllWords();
    return all.filter(function (w) {
      const key = w.word.toLowerCase();
      return (state.mistakes[key] || 0) > 0;
    });
  }

  function speakEnglish(text, slow) {
    const rate = slow ? 0.65 : 0.9;
    const ok = window.DictationEngine.SpeechHelper.speak(text, state.accent, rate);
    if (!ok) {
      showToast('此瀏覽器暫不支援語音朗讀，請用 Safari / Chrome 開啟', 'error');
    }
  }

  function speakCantonese(text) {
    const clean = String(text || '').replace(/（.*?）/g, '');
    const ok = window.DictationEngine.SpeechHelper.speak(clean, 'zh-HK', 0.92);
    if (!ok) {
      showToast('此瀏覽器暫不支援粵語朗讀', 'error');
    }
  }

  function fireConfetti() {
    if (typeof window.confetti === 'function') {
      try {
        window.confetti({
          particleCount: 50,
          spread: 65,
          origin: { y: 0.72 }
        });
      } catch (e) {}
    }
  }

  // ---------- Session Lifecycle ----------

  function startSession(words, unitTitle) {
    if (!words || words.length === 0) {
      showToast('呢個單元未有生字，請先去「家長管理」加入生字！', 'error');
      return;
    }
    const questions = window.DictationEngine.generateSession(words, getAllWords(), {
      mode: state.mode,
      count: state.roundCount === 'all' ? words.length : Number(state.roundCount)
    });

    session = {
      unitTitle: unitTitle || '英文默書練習',
      sourceWords: words,
      questions: questions,
      index: 0,
      results: [],
      placed: [],
      inputText: '',
      checked: false,
      isCorrect: false,
      showHint: false,
      showChinese: !!state.showChineseByDefault,
      paperRevealed: false,
      attemptsOnCurrent: 0,
      streak: 0,
      praiseText: PRAISE[0]
    };

    initCurrentQuestionState();
    render();

    if (state.autoSpeak) {
      setTimeout(function () {
        if (session && session.questions[session.index]) {
          speakEnglish(session.questions[session.index].target, false);
        }
      }, 280);
    }
  }

  function initCurrentQuestionState() {
    const q = session.questions[session.index];
    session.checked = false;
    session.isCorrect = false;
    session.inputText = '';
    session.paperRevealed = false;
    session.attemptsOnCurrent = 0;

    if (q.mode === 'tiles') {
      q.tiles.forEach(function (t) { t.used = false; });
      session.placed = q.target.split('').map(function (ch) {
        return ch === ' ' ? { space: true, char: ' ' } : null;
      });
    } else if (q.mode === 'missing') {
      q.tiles.forEach(function (t) { t.used = false; });
      session.placed = q.template.map(function (slot) {
        return slot.given ? { given: true, char: slot.char } : null;
      });
    } else {
      session.placed = [];
    }
  }

  function recordResult(word, correct) {
    const key = word.toLowerCase();
    if (correct) {
      state.stars += 1;
      state.mastered[key] = (state.mastered[key] || 0) + 1;
      if (state.mistakes[key] && state.mistakes[key] > 0) {
        state.mistakes[key] = Math.max(0, state.mistakes[key] - 1);
        if (state.mistakes[key] === 0) delete state.mistakes[key];
      }
    } else {
      state.mistakes[key] = (state.mistakes[key] || 0) + 1;
    }
    saveState();
  }

  function handleCorrect(q) {
    const prevUnlocked = STICKERS.filter(function (s) { return state.stars >= s.stars; }).length;
    session.checked = true;
    session.isCorrect = true;
    const firstTry = session.attemptsOnCurrent === 0;
    if (firstTry) {
      session.streak += 1;
    }
    session.praiseText = PRAISE[Math.floor(Math.random() * PRAISE.length)];
    recordResult(q.target, true);
    session.results.push({ item: q.item, correct: firstTry });
    window.DictationEngine.SoundFX.playCorrect();
    fireConfetti();

    const newUnlocked = STICKERS.filter(function (s) { return state.stars >= s.stars; }).length;
    if (newUnlocked > prevUnlocked) {
      const unlocked = STICKERS[newUnlocked - 1];
      showToast('🎉 解鎖新貼紙：' + unlocked.icon + ' ' + unlocked.name + '！', 'success');
    }
    render();
  }

  function handleWrong(q) {
    session.attemptsOnCurrent += 1;
    session.streak = 0;
    session.checked = true;
    session.isCorrect = false;
    recordResult(q.target, false);
    window.DictationEngine.SoundFX.playWrong();
    render();
  }

  function nextQuestion() {
    if (!session) return;
    if (session.index + 1 < session.questions.length) {
      session.index += 1;
      initCurrentQuestionState();
      render();
      if (state.autoSpeak) {
        setTimeout(function () {
          if (session && session.questions[session.index]) {
            speakEnglish(session.questions[session.index].target, false);
          }
        }, 250);
      }
    } else {
      session.finished = true;
      fireConfetti();
      render();
    }
  }

  // ---------- Rendering ----------

  function render() {
    window.DictationEngine.SoundFX.muted = !!state.muted;

    const starEl = document.getElementById('star-count');
    if (starEl) starEl.textContent = String(state.stars);

    const muteBtn = document.getElementById('btn-mute');
    if (muteBtn) {
      muteBtn.setAttribute('aria-pressed', state.muted ? 'true' : 'false');
      muteBtn.innerHTML = state.muted ? '🔇' : '🔊';
      muteBtn.title = state.muted ? '已靜音（按此開啟音效）' : '音效已開（按此靜音）';
    }

    renderSubjectNav();

    const main = document.getElementById('app-main');
    if (!main) return;

    if (state.activeSubject !== 'english') {
      main.innerHTML = renderComingSoonView(state.activeSubject);
      return;
    }

    if (!session) {
      main.innerHTML = renderHomeView();
    } else if (session.finished) {
      main.innerHTML = renderSummaryView();
    } else {
      main.innerHTML = renderPracticeView();
      if (session.questions[session.index].mode === 'dictation' && !session.checked) {
        const inp = document.getElementById('dictation-input');
        if (inp) {
          inp.value = session.inputText;
        }
      }
    }
  }

  function renderSubjectNav() {
    const nav = document.getElementById('subject-nav');
    if (!nav) return;
    const subjects = [
      { id: 'english', label: '🇬🇧 英文默書（雙語）', ready: true },
      { id: 'chinese', label: '🇭🇰 中文 (粵語)', ready: false },
      { id: 'math', label: '🔢 小一數學', ready: false },
      { id: 'other', label: '🌍 常識 / 其他', ready: false }
    ];
    nav.innerHTML = subjects
      .map(function (s) {
        const active = state.activeSubject === s.id;
        return (
          '<button data-action="switch-subject" data-subject="' +
          s.id +
          '" class="tap-btn px-3.5 py-2 rounded-2xl text-sm font-bold whitespace-nowrap border transition ' +
          (active
            ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
            : 'bg-white text-slate-600 border-slate-200 hover:border-indigo-300') +
          '">' +
          s.label +
          (!s.ready ? ' <span class="text-[10px] opacity-75 ml-0.5">Soon</span>' : '') +
          '</button>'
        );
      })
      .join('');
  }

  function renderComingSoonView(subjectId) {
    const info = {
      chinese: {
        icon: '🇭🇰',
        title: '中文默書與認字（廣東話語音）',
        desc: '下一步就會加入：粵語讀音默書、聽音揀字、詞語配對同重組句子。而家喺英文默書入面已經內置咗中英對照同粵語朗讀，可以一路練英文一路認中文字！'
      },
      math: {
        icon: '🔢',
        title: '小一數學動態練習',
        desc: '完全唔寫死題目：10／20 以內加減、比較大細、認鐘面同簡單應用題，每次開都即時隨機出新題。'
      },
      other: {
        icon: '🌍',
        title: '常識 / 科學 / 人文溫習卡',
        desc: '翻轉溫習卡、是非題同配對題，之後上載重點筆記就可以自動生成。'
      }
    }[subjectId];

    return (
      '<div class="max-w-xl mx-auto bg-white rounded-3xl border border-slate-200 p-8 text-center shadow-sm pop-in">' +
      '<div class="text-5xl mb-3">' + info.icon + '</div>' +
      '<h2 class="text-xl font-extrabold text-slate-800 mb-2">' + info.title + '</h2>' +
      '<p class="text-slate-600 text-sm leading-relaxed mb-6">' + info.desc + '</p>' +
      '<button data-action="switch-subject" data-subject="english" class="tap-btn bg-indigo-600 hover:bg-indigo-700 text-white font-bold px-6 py-3 rounded-2xl shadow-sm">返去英文默書練習</button>' +
      '</div>'
    );
  }

  function renderStickerShelf() {
    const nextSticker = STICKERS.find(function (s) { return state.stars < s.stars; });
    const progressMsg = nextSticker
      ? '仲差 ' + (nextSticker.stars - state.stars) + ' 粒 ⭐ 解鎖 ' + nextSticker.icon + ' ' + nextSticker.name
      : '🎉 所有貼紙已經解鎖晒！';

    return (
      '<section class="bg-gradient-to-r from-amber-50 via-yellow-50 to-orange-50 rounded-3xl border-2 border-amber-200/80 p-4 shadow-xs">' +
      '<div class="flex flex-wrap items-center justify-between gap-2 mb-2.5">' +
      '<div class="font-extrabold text-amber-900 text-sm">🏅 貼紙收集冊（答啱儲星星解鎖）</div>' +
      '<div class="text-xs font-bold text-amber-700 bg-white/80 px-3 py-1 rounded-xl">' + progressMsg + '</div>' +
      '</div>' +
      '<div class="flex items-center gap-2 overflow-x-auto pb-1">' +
      STICKERS.map(function (s) {
        const unlocked = state.stars >= s.stars;
        return (
          '<div class="shrink-0 flex flex-col items-center justify-center w-16 py-2 rounded-2xl border ' +
          (unlocked ? 'bg-white border-amber-300 shadow-xs' : 'bg-white/40 border-amber-200/60 opacity-50 grayscale') +
          '" title="' + s.name + '（需要 ' + s.stars + ' 粒星）">' +
          '<span class="text-2xl">' + (unlocked ? s.icon : '🔒') + '</span>' +
          '<span class="text-[10px] font-bold text-slate-600 mt-0.5 truncate max-w-[56px]">' + (unlocked ? s.name : s.stars + '⭐') + '</span>' +
          '</div>'
        );
      }).join('') +
      '</div>' +
      '</section>'
    );
  }

  function renderHomeView() {
    const units = getUnits();
    const hasSelected = units.some(function (u) { return u.id === state.selectedUnitId; });
    if (!hasSelected && units.length > 0) {
      state.selectedUnitId = units[0].id;
    }
    const selectedUnit = units.find(function (u) { return u.id === state.selectedUnitId; }) || units[0];
    const mistakeWords = getMistakeWords();

    const modes = [
      { id: 'mixed', icon: '🎲', name: '混合大挑戰', desc: '自動隨機切換題型' },
      { id: 'tiles', icon: '🧩', name: '字母拼拼樂', desc: '大粒方塊點按串字' },
      { id: 'missing', icon: '✏️', name: '漏字填空', desc: '隨機遮字填返字母' },
      { id: 'listen', icon: '👂', name: '聽音揀字', desc: '聽發音揀啱嘅生字' },
      { id: 'dictation', icon: '📝', name: '真實默書', desc: '打字或紙上默書核對' }
    ];

    const counts = [
      { id: 5, label: '5 題（輕鬆）' },
      { id: 8, label: '8 題（標準）' },
      { id: 'all', label: '全單元' }
    ];

    let unitsHtml = units
      .map(function (u) {
        const isSelected = selectedUnit && u.id === selectedUnit.id;
        const wordList = u.words || [];
        const masteredCount = wordList.filter(function (w) {
          return (state.mastered[w.word.toLowerCase()] || 0) > 0;
        }).length;
        const isPreviewOpen = state.previewUnitId === u.id;
        const isPassageOpen = state.passageUnitId === u.id;
        const hasPassage = Array.isArray(u.passage) && u.passage.length > 0;

        const previewHtml = isPreviewOpen
          ? '<div class="mt-3 pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-2">' +
            wordList
              .map(function (w) {
                return (
                  '<div class="flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-indigo-50/70 border border-indigo-100">' +
                  '<button data-action="speak-preview" data-word="' + escapeHtml(w.word) + '" class="tap-btn text-left flex items-center gap-2 min-w-0 flex-1">' +
                  '<span class="text-xl shrink-0">' + (w.emoji || '🔤') + '</span>' +
                  '<div class="min-w-0">' +
                  '<div class="font-extrabold text-indigo-900 text-sm truncate">' +
                  (w.singular ? '<span class="text-xs font-semibold text-indigo-400">' + escapeHtml(w.singular) + ' → </span>' : '') +
                  escapeHtml(w.word) +
                  '</div>' +
                  (w.hint ? '<div class="text-xs font-semibold text-slate-600 truncate">' + escapeHtml(w.hint) + '</div>' : '') +
                  '</div></button>' +
                  '<div class="flex items-center gap-1 shrink-0">' +
                  '<button data-action="speak-preview" data-word="' + escapeHtml(w.word) + '" class="tap-btn px-2 py-1 rounded-lg bg-white text-indigo-600 text-xs font-bold border border-indigo-100" title="聽英文">🇬🇧</button>' +
                  (w.hint
                    ? '<button data-action="speak-cantonese" data-text="' + escapeHtml(w.hint) + '" class="tap-btn px-2 py-1 rounded-lg bg-white text-emerald-700 text-xs font-bold border border-emerald-100" title="聽粵語中文">🇭🇰</button>'
                    : '') +
                  '</div></div>'
                );
              })
              .join('') +
            '</div>'
          : '';

        const passageHtml =
          hasPassage && isPassageOpen
            ? '<div class="mt-3 pt-3 border-t border-slate-100 space-y-2">' +
              '<div class="flex items-center justify-between mb-1">' +
              '<span class="text-xs font-extrabold text-violet-700">📖 雙語課文朗讀（按句子聽英文／粵語）</span>' +
              '<button data-action="speak-passage-all" data-unit="' + escapeHtml(u.id) + '" class="tap-btn px-3 py-1 rounded-xl bg-violet-600 text-white text-xs font-bold">🔊 讀全篇英文</button>' +
              '</div>' +
              u.passage
                .map(function (line) {
                  return (
                    '<div class="p-3 rounded-2xl bg-violet-50/60 border border-violet-100 flex items-center justify-between gap-2">' +
                    '<div class="min-w-0">' +
                    '<div class="font-extrabold text-slate-800 text-sm">' + escapeHtml(line.en) + '</div>' +
                    '<div class="text-xs font-semibold text-violet-700 mt-0.5">' + escapeHtml(line.zh) + '</div>' +
                    '</div>' +
                    '<div class="flex items-center gap-1 shrink-0">' +
                    '<button data-action="speak-preview" data-word="' + escapeHtml(line.en) + '" class="tap-btn px-2.5 py-1.5 rounded-xl bg-white border border-violet-200 text-xs font-bold text-indigo-700">🇬🇧 讀</button>' +
                    '<button data-action="speak-cantonese" data-text="' + escapeHtml(line.zh) + '" class="tap-btn px-2.5 py-1.5 rounded-xl bg-white border border-emerald-200 text-xs font-bold text-emerald-700">🇭🇰 粵</button>' +
                    '</div></div>'
                  );
                })
                .join('') +
              '</div>'
            : '';

        return (
          '<div class="rounded-2xl border-2 p-4 transition ' +
          (isSelected ? 'border-indigo-500 bg-indigo-50/40 shadow-sm' : 'border-slate-200 bg-white hover:border-indigo-200') +
          '">' +
          '<div class="flex flex-wrap items-start justify-between gap-2">' +
          '<button data-action="select-unit" data-unit="' +
          escapeHtml(u.id) +
          '" class="text-left flex-1 min-w-[200px]">' +
          '<div class="flex items-center gap-2 flex-wrap">' +
          '<span class="inline-block w-3 h-3 rounded-full shrink-0 ' +
          (isSelected ? 'bg-indigo-600' : 'bg-slate-300') +
          '"></span>' +
          (u.termTag
            ? '<span class="px-2 py-0.5 rounded-lg bg-rose-100 text-rose-700 text-[10px] font-extrabold">' + escapeHtml(u.termTag) + '</span>'
            : '') +
          '<span class="font-extrabold text-slate-800 text-base">' +
          escapeHtml(u.title) +
          '</span>' +
          '</div>' +
          (u.subtitle ? '<p class="text-xs text-slate-500 mt-1 ml-5">' + escapeHtml(u.subtitle) + '</p>' : '') +
          '<div class="mt-2 ml-5 flex items-center gap-3 text-xs font-semibold text-slate-500">' +
          '<span>共 ' + wordList.length + ' 個生字</span>' +
          '<span class="text-emerald-600">✓ 已掌握 ' + masteredCount + '/' + wordList.length + '</span>' +
          '</div>' +
          '</button>' +
          '<div class="flex items-center gap-1.5 shrink-0">' +
          (hasPassage
            ? '<button data-action="toggle-passage" data-unit="' +
              escapeHtml(u.id) +
              '" class="tap-btn px-3 py-1.5 rounded-xl text-xs font-bold border border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-100">' +
              (isPassageOpen ? '收起課文' : '📖 雙語課文') +
              '</button>'
            : '') +
          '<button data-action="toggle-preview" data-unit="' +
          escapeHtml(u.id) +
          '" class="tap-btn px-3 py-1.5 rounded-xl text-xs font-bold border border-slate-200 bg-white text-slate-600 hover:bg-slate-50">' +
          (isPreviewOpen ? '收起生字' : '👀 雙語預習') +
          '</button>' +
          '</div>' +
          '</div>' +
          passageHtml +
          previewHtml +
          '</div>'
        );
      })
      .join('');

    const mistakeBanner =
      mistakeWords.length > 0
        ? '<div class="bg-rose-50 border-2 border-rose-200 rounded-3xl p-4 flex flex-wrap items-center justify-between gap-3">' +
          '<div class="flex items-center gap-3">' +
          '<span class="text-2xl">📌</span>' +
          '<div><div class="font-extrabold text-rose-900 text-sm">錯題重溫簿</div>' +
          '<div class="text-xs text-rose-700">而家有 ' + mistakeWords.length + ' 個生字可以重溫，練熟就會自動消除！</div></div>' +
          '</div>' +
          '<button data-action="start-mistakes" class="tap-btn px-4 py-2.5 rounded-2xl bg-rose-500 hover:bg-rose-600 text-white font-extrabold text-sm shadow-sm">即刻重溫錯字</button>' +
          '</div>'
        : '';

    return (
      '<div class="space-y-5 pop-in">' +
      renderStickerShelf() +
      mistakeBanner +
      '<section class="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-sm">' +
      '<div class="flex flex-wrap items-center justify-between gap-2 mb-4">' +
      '<h2 class="text-lg font-extrabold text-slate-800">1. 揀選默書單元</h2>' +
      '<div class="flex items-center gap-2">' +
      '<button data-action="start-all-term" class="tap-btn text-xs font-extrabold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-3 py-1.5 rounded-xl">🌟 綜合默書（全 3 部分）</button>' +
      '<button data-action="open-parent" class="tap-btn text-xs font-bold text-indigo-600 bg-indigo-50 hover:bg-indigo-100 px-3 py-1.5 rounded-xl">＋ 加入生字</button>' +
      '</div></div>' +
      '<div class="space-y-3">' + unitsHtml + '</div>' +
      '</section>' +

      '<section class="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-sm">' +
      '<h2 class="text-lg font-extrabold text-slate-800 mb-3">2. 揀選練習模式（每次即時隨機出題）</h2>' +
      '<div class="grid grid-cols-2 sm:grid-cols-5 gap-2.5">' +
      modes
        .map(function (m) {
          const active = state.mode === m.id;
          return (
            '<button data-action="select-mode" data-mode="' +
            m.id +
            '" class="tap-btn text-left p-3 rounded-2xl border-2 transition ' +
            (active
              ? 'border-indigo-500 bg-indigo-50 text-indigo-900 shadow-sm'
              : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-200') +
            '">' +
            '<div class="text-2xl mb-1">' + m.icon + '</div>' +
            '<div class="font-extrabold text-sm">' + m.name + '</div>' +
            '<div class="text-[11px] text-slate-500 mt-0.5 leading-tight">' + m.desc + '</div>' +
            '</button>'
          );
        })
        .join('') +
      '</div>' +

      '<div class="mt-5 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4">' +
      '<div class="flex items-center gap-2 flex-wrap">' +
      '<span class="text-xs font-bold text-slate-500">每次題數：</span>' +
      counts
        .map(function (c) {
          const active = String(state.roundCount) === String(c.id);
          return (
            '<button data-action="select-count" data-count="' +
            c.id +
            '" class="tap-btn px-3 py-1.5 rounded-xl text-xs font-bold border ' +
            (active ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-600 border-slate-200') +
            '">' +
            c.label +
            '</button>'
          );
        })
        .join('') +
      '</div>' +
      '<button data-action="start-practice" class="tap-btn w-full sm:w-auto px-8 py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-base shadow-md">🚀 開始默書練習</button>' +
      '</div>' +
      '</section>' +
      '</div>'
    );
  }

  function renderPracticeView() {
    const q = session.questions[session.index];
    const progressPct = Math.round(((session.index + (session.checked && session.isCorrect ? 1 : 0)) / session.questions.length) * 100);

    let bodyHtml = '';
    if (q.mode === 'tiles' || q.mode === 'missing') {
      bodyHtml = renderTilesOrMissingBody(q);
    } else if (q.mode === 'listen') {
      bodyHtml = renderListenPickBody(q);
    } else {
      bodyHtml = renderFullDictationBody(q);
    }

    const bilingualCard = session.showChinese
      ? '<div class="mt-4 inline-flex flex-wrap items-center justify-center gap-2.5 px-5 py-2.5 rounded-2xl bg-emerald-50/90 border border-emerald-200">' +
        '<span class="text-3xl">' + (q.item.emoji || '✨') + '</span>' +
        '<div class="text-left">' +
        '<div class="text-[11px] font-bold text-emerald-600">中文意思（學埋中文！）</div>' +
        '<div class="text-lg font-extrabold text-emerald-950">' + escapeHtml(q.item.hint || '聽發音拼出英文字') + '</div>' +
        '</div>' +
        (q.item.hint
          ? '<button data-action="speak-cantonese" data-text="' + escapeHtml(q.item.hint) + '" class="tap-btn px-3 py-1.5 rounded-xl bg-white border border-emerald-200 text-emerald-700 text-xs font-extrabold">🇭🇰 粵語讀</button>'
          : '') +
        '</div>'
      : '';

    const phonicsHintBox = session.showHint
      ? '<div class="mt-2.5 inline-flex flex-wrap items-center justify-center gap-2 px-4 py-2 rounded-2xl bg-amber-50 border border-amber-200 text-xs font-bold text-amber-900">' +
        (q.item.singular ? '<span>單數：<strong>' + escapeHtml(q.item.singular) + '</strong> (' + escapeHtml(q.item.rule || '') + ')</span>' : '') +
        (q.item.phonics ? '<span class="px-2 py-0.5 rounded-lg bg-white text-amber-700">Phonics: ' + escapeHtml(q.item.phonics) + '</span>' : '') +
        '<span>開頭：' + escapeHtml(q.target[0]) + '</span>' +
        '</div>'
      : '';

    let feedbackHtml = '';
    if (session.checked) {
      if (session.isCorrect) {
        feedbackHtml =
          '<div class="mt-5 p-4 rounded-2xl bg-emerald-50 border-2 border-emerald-200 text-left pop-in">' +
          '<div class="flex flex-wrap items-center justify-between gap-3">' +
          '<div class="flex items-center gap-3">' +
          '<span class="text-3xl">' + (q.item.emoji || '🌟') + '</span>' +
          '<div>' +
          '<div class="font-extrabold text-emerald-800 text-base">' + escapeHtml(session.praiseText) + ' 正確：' + escapeHtml(q.target) + '</div>' +
          (q.item.sentence
            ? '<div class="text-xs font-bold text-slate-700 mt-1">' + escapeHtml(q.item.sentence) + '</div>'
            : '') +
          (q.item.sentenceZh
            ? '<div class="text-xs font-semibold text-emerald-700 mt-0.5 flex items-center gap-2 flex-wrap"><span>' + escapeHtml(q.item.sentenceZh) + '</span>' +
              '<button data-action="speak-cantonese" data-text="' + escapeHtml(q.item.sentenceZh) + '" class="tap-btn px-2 py-0.5 rounded-lg bg-white border border-emerald-200 text-[11px] font-bold text-emerald-700">🇭🇰 讀中文句</button></div>'
            : '') +
          '</div></div>' +
          '<button data-action="next-question" class="tap-btn px-6 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm shadow-sm">' +
          (session.index + 1 < session.questions.length ? '下一題 →' : '睇成績 🎉') +
          '</button></div></div>';
      } else {
        feedbackHtml =
          '<div class="mt-5 p-4 rounded-2xl bg-rose-50 border-2 border-rose-200 flex flex-wrap items-center justify-between gap-3 pop-in">' +
          '<div class="flex items-center gap-3 text-left">' +
          '<span class="text-2xl">💡</span>' +
          '<div>' +
          '<div class="font-extrabold text-rose-800 text-sm">差少少咋，再聽多次試下！</div>' +
          (session.attemptsOnCurrent >= 2
            ? '<div class="text-xs text-rose-700 mt-0.5">提示：正確串法係 <strong class="tracking-wider">' + escapeHtml(q.target) + '</strong></div>'
            : '<div class="text-xs text-rose-700 mt-0.5">可以按「慢速讀」或者「Phonics 提示」幫手</div>') +
          '</div></div>' +
          '<div class="flex gap-2">' +
          '<button data-action="retry-question" class="tap-btn px-4 py-2.5 rounded-2xl bg-white border border-rose-300 text-rose-700 font-bold text-sm">再試一次</button>' +
          '<button data-action="next-question" class="tap-btn px-4 py-2.5 rounded-2xl bg-rose-500 text-white font-bold text-sm">跳去下一題</button>' +
          '</div></div>';
      }
    }

    return (
      '<div class="max-w-2xl mx-auto space-y-4 pop-in">' +
      '<div class="flex items-center justify-between gap-2 flex-wrap">' +
      '<button data-action="exit-session" class="tap-btn px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-slate-600 text-xs font-bold hover:bg-slate-50">← 返回單元</button>' +
      '<div class="flex items-center gap-2">' +
      (session.streak >= 2
        ? '<span class="px-3 py-1.5 rounded-xl bg-orange-100 text-orange-700 text-xs font-extrabold">🔥 連勝 x' + session.streak + '</span>'
        : '') +
      '<div class="text-xs font-extrabold text-indigo-700 bg-indigo-50 px-3 py-1.5 rounded-xl">' +
      escapeHtml(q.modeLabel) + ' · 第 ' + (session.index + 1) + ' / ' + session.questions.length + ' 題' +
      '</div></div></div>' +

      '<div class="w-full h-3 bg-slate-200 rounded-full overflow-hidden">' +
      '<div class="h-full bg-indigo-500 rounded-full transition-all duration-300" style="width:' + progressPct + '%"></div>' +
      '</div>' +

      '<div class="bg-white rounded-3xl border border-slate-200 p-5 sm:p-7 shadow-sm text-center">' +
      '<div class="flex flex-wrap items-center justify-center gap-2">' +
      '<button data-action="speak-word" class="tap-btn inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-base shadow-md">🔊 讀英文</button>' +
      '<button data-action="speak-slow" class="tap-btn inline-flex items-center gap-1.5 px-4 py-3 rounded-2xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 font-bold text-sm">🐢 慢速</button>' +
      (q.item.sentence
        ? '<button data-action="speak-sentence" class="tap-btn inline-flex items-center gap-1.5 px-4 py-3 rounded-2xl bg-violet-50 hover:bg-violet-100 border border-violet-200 text-violet-800 font-bold text-sm">💬 聽例句</button>'
        : '') +
      '<button data-action="toggle-chinese" class="tap-btn inline-flex items-center gap-1 px-3.5 py-3 rounded-2xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 font-bold text-xs">' +
      (session.showChinese ? '🙈 隱藏中文' : '🇭🇰 顯示中文') +
      '</button>' +
      '<button data-action="toggle-hint" class="tap-btn inline-flex items-center gap-1 px-3.5 py-3 rounded-2xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 font-bold text-xs">' +
      (session.showHint ? '收起提示' : '💡 Phonics') +
      '</button>' +
      '</div>' +

      '<div class="flex flex-col items-center">' +
      bilingualCard +
      phonicsHintBox +
      '</div>' +

      '<div class="mt-6">' + bodyHtml + '</div>' +
      feedbackHtml +
      '</div>' +
      '</div>'
    );
  }

  function renderTilesOrMissingBody(q) {
    const slotsHtml = session.placed
      .map(function (slot, idx) {
        if (slot && slot.space) {
          return '<div class="w-5 flex items-center justify-center text-slate-300 font-bold">·</div>';
        }
        if (slot && slot.given) {
          return (
            '<div class="letter-slot given border-2 inline-flex items-center justify-center px-2">' +
            escapeHtml(slot.char) +
            '</div>'
          );
        }
        let stateClass = slot ? 'filled border-2' : 'border-2 border-dashed border-slate-300 bg-slate-50 text-slate-300';
        if (session.checked) {
          stateClass = session.isCorrect ? 'correct border-2' : 'wrong border-2';
        }
        return (
          '<button data-action="remove-slot" data-slot="' +
          idx +
          '" class="tap-btn letter-slot ' +
          stateClass +
          ' inline-flex items-center justify-center px-2">' +
          (slot ? escapeHtml(slot.char) : '_') +
          '</button>'
        );
      })
      .join('');

    const tilesHtml = q.tiles
      .map(function (t) {
        return (
          '<button data-action="pick-tile" data-tile="' +
          escapeHtml(t.id) +
          '" ' +
          (t.used || (session.checked && session.isCorrect) ? 'disabled' : '') +
          ' class="tap-btn letter-tile border-2 px-3 ' +
          (t.used
            ? 'bg-slate-100 border-slate-200 text-slate-300 shadow-none cursor-default'
            : 'bg-white border-indigo-200 text-indigo-700 hover:bg-indigo-50') +
          '">' +
          escapeHtml(t.char) +
          '</button>'
        );
      })
      .join('');

    const allFilled = session.placed.every(function (s) { return s !== null; });

    return (
      '<div class="flex flex-wrap justify-center gap-1.5 sm:gap-2 mb-6">' + slotsHtml + '</div>' +
      '<div class="flex flex-wrap justify-center gap-2 sm:gap-2.5 max-w-lg mx-auto mb-6">' + tilesHtml + '</div>' +
      (!session.checked
        ? '<div class="flex justify-center gap-3">' +
          '<button data-action="clear-slots" class="tap-btn px-5 py-3 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-sm">↺ 清除重拼</button>' +
          '<button data-action="check-answer" ' +
          (allFilled ? '' : 'disabled') +
          ' class="tap-btn px-8 py-3 rounded-2xl font-extrabold text-base shadow-sm ' +
          (allFilled ? 'bg-emerald-500 hover:bg-emerald-600 text-white' : 'bg-slate-200 text-slate-400 cursor-not-allowed') +
          '">✓ 檢查答案</button>' +
          '</div>'
        : '')
    );
  }

  function renderListenPickBody(q) {
    return (
      '<p class="text-sm font-bold text-slate-500 mb-4">聽清楚發音，揀出正確嘅英文字：</p>' +
      '<div class="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-lg mx-auto">' +
      q.choices
        .map(function (choice) {
          const isTarget = choice.word.toLowerCase() === q.target.toLowerCase();
          let btnClass = 'bg-white border-slate-200 text-slate-800 hover:border-indigo-400 hover:bg-indigo-50/50';
          if (session.checked && isTarget) {
            btnClass = 'bg-emerald-50 border-emerald-500 text-emerald-800';
          }
          return (
            '<button data-action="pick-choice" data-word="' +
            escapeHtml(choice.word) +
            '" ' +
            (session.checked && session.isCorrect ? 'disabled' : '') +
            ' class="tap-btn py-5 px-4 rounded-2xl border-2 text-2xl font-extrabold tracking-wide shadow-sm ' +
            btnClass +
            '">' +
            escapeHtml(choice.word) +
            '</button>'
          );
        })
        .join('') +
      '</div>'
    );
  }

  function renderFullDictationBody(q) {
    const paperBlock = session.paperRevealed
      ? '<div class="mt-4 p-4 rounded-2xl bg-indigo-50 border border-indigo-200 pop-in">' +
        '<div class="text-xs font-bold text-indigo-500 mb-1">正確答案</div>' +
        '<div class="text-3xl font-extrabold tracking-widest text-indigo-900 mb-3">' + escapeHtml(q.target) + '</div>' +
        '<div class="flex flex-wrap justify-center gap-3">' +
        '<button data-action="self-mark-correct" class="tap-btn px-5 py-2.5 rounded-2xl bg-emerald-500 hover:bg-emerald-600 text-white font-extrabold text-sm">✓ 我喺紙上默啱咗</button>' +
        '<button data-action="self-mark-wrong" class="tap-btn px-5 py-2.5 rounded-2xl bg-rose-500 hover:bg-rose-600 text-white font-extrabold text-sm">↺ 默錯咗，記落錯題簿</button>' +
        '</div></div>'
      : '';

    return (
      '<div class="max-w-md mx-auto">' +
      '<p class="text-xs font-bold text-slate-500 mb-2">可以直接打字，或者喺默書簿寫完再按「紙上核對」</p>' +
      '<input id="dictation-input" type="text" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" placeholder="喺度打英文字..." ' +
      (session.checked && session.isCorrect ? 'disabled ' : '') +
      'class="w-full text-center text-2xl font-extrabold tracking-widest py-4 px-4 rounded-2xl border-2 border-indigo-200 focus:border-indigo-500 focus:outline-none bg-slate-50/60" />' +
      (!session.checked
        ? '<div class="mt-4 flex flex-wrap justify-center gap-3">' +
          '<button data-action="check-answer" class="tap-btn px-7 py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-600 text-white font-extrabold text-base shadow-sm">✓ 檢查串字</button>' +
          '<button data-action="reveal-paper" class="tap-btn px-5 py-3 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-sm">📖 紙上默書：睇答案</button>' +
          '</div>' +
          paperBlock
        : '') +
      '</div>'
    );
  }

  function renderSummaryView() {
    const total = session.questions.length;
    const firstTryCorrect = session.results.filter(function (r) { return r.correct; }).length;
    const missedInRound = session.results.filter(function (r) { return !r.correct; }).map(function (r) { return r.item; });

    return (
      '<div class="max-w-xl mx-auto bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 text-center shadow-sm pop-in">' +
      '<div class="text-5xl mb-2">🏆</div>' +
      '<h2 class="text-2xl font-extrabold text-slate-800">完成今輪練習！</h2>' +
      '<p class="text-sm text-slate-500 mt-1">' + escapeHtml(session.unitTitle) + '</p>' +

      '<div class="grid grid-cols-2 gap-3 my-6">' +
      '<div class="p-4 rounded-2xl bg-indigo-50 border border-indigo-100">' +
      '<div class="text-xs font-bold text-indigo-500">一次過答啱</div>' +
      '<div class="text-3xl font-extrabold text-indigo-700 mt-1">' + firstTryCorrect + ' / ' + total + '</div>' +
      '</div>' +
      '<div class="p-4 rounded-2xl bg-amber-50 border border-amber-100">' +
      '<div class="text-xs font-bold text-amber-600">總共儲到星星</div>' +
      '<div class="text-3xl font-extrabold text-amber-600 mt-1">⭐ ' + state.stars + '</div>' +
      '</div>' +
      '</div>' +

      '<div class="text-left space-y-2 mb-6">' +
      session.results
        .map(function (r) {
          return (
            '<div class="flex items-center justify-between gap-2 px-4 py-2.5 rounded-2xl ' +
            (r.correct ? 'bg-emerald-50/70' : 'bg-rose-50/70') +
            '">' +
            '<div class="flex items-center gap-2 min-w-0">' +
            '<span>' + (r.correct ? '✅' : '📌') + '</span>' +
            '<span>' + (r.item.emoji || '') + '</span>' +
            '<span class="font-extrabold text-slate-800">' + escapeHtml(r.item.word) + '</span>' +
            (r.item.hint ? '<span class="text-xs text-slate-600 truncate">' + escapeHtml(r.item.hint) + '</span>' : '') +
            '</div>' +
            '<div class="flex gap-1 shrink-0">' +
            '<button data-action="speak-preview" data-word="' + escapeHtml(r.item.word) + '" class="tap-btn text-xs font-bold text-indigo-600 px-2 py-1 rounded-xl bg-white border border-slate-200">🇬🇧</button>' +
            (r.item.hint
              ? '<button data-action="speak-cantonese" data-text="' + escapeHtml(r.item.hint) + '" class="tap-btn text-xs font-bold text-emerald-700 px-2 py-1 rounded-xl bg-white border border-slate-200">🇭🇰</button>'
              : '') +
            '</div></div>'
          );
        })
        .join('') +
      '</div>' +

      '<div class="flex flex-wrap justify-center gap-3">' +
      '<button data-action="restart-same" class="tap-btn px-6 py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-sm shadow-sm">🎲 再練一次（新隨機題）</button>' +
      (missedInRound.length > 0
        ? '<button data-action="retry-missed-round" class="tap-btn px-6 py-3 rounded-2xl bg-amber-500 hover:bg-amber-600 text-white font-extrabold text-sm shadow-sm">📌 只練今次錯字 (' + missedInRound.length + ')</button>'
        : '') +
      '<button data-action="exit-session" class="tap-btn px-5 py-3 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-sm">返回主頁</button>' +
      '</div>' +
      '</div>'
    );
  }

  // ---------- Parent Syllabus Modal ----------

  function openParentModal() {
    pendingResetConfirm = false;
    const modal = document.getElementById('parent-modal');
    if (!modal) return;
    modal.classList.remove('hidden');
    renderParentModalBody();
  }

  function closeParentModal() {
    const modal = document.getElementById('parent-modal');
    if (modal) modal.classList.add('hidden');
  }

  function renderParentModalBody() {
    const tabsEl = document.getElementById('modal-tabs');
    const bodyEl = document.getElementById('modal-body');
    if (!tabsEl || !bodyEl) return;

    const tabs = [
      { id: 'quick', label: '➕ 快速貼生字' },
      { id: 'json', label: '📦 單元與 JSON 匯出' },
      { id: 'settings', label: '⚙️ 語音與重設' }
    ];

    tabsEl.innerHTML = tabs
      .map(function (t) {
        const active = activeModalTab === t.id;
        return (
          '<button data-action="modal-tab" data-tab="' +
          t.id +
          '" class="tap-btn px-3.5 py-2 rounded-xl text-xs font-extrabold ' +
          (active ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200') +
          '">' +
          t.label +
          '</button>'
        );
      })
      .join('');

    if (activeModalTab === 'quick') {
      bodyEl.innerHTML =
        '<div class="space-y-4">' +
        '<div>' +
        '<label class="block text-xs font-extrabold text-slate-700 mb-1">單元名稱</label>' +
        '<input id="quick-unit-title" type="text" placeholder="例如：2nd Term 2nd Dictation" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold focus:border-indigo-500 focus:outline-none" />' +
        '</div>' +
        '<div>' +
        '<label class="block text-xs font-extrabold text-slate-700 mb-1">貼上生字表（每行一個字；可選填：生字 | 中文意思 | 例句 | phonics）</label>' +
        '<textarea id="quick-words-input" rows="6" placeholder="apple | 蘋果 | I eat an apple. | ap-ple\nbanana | 香蕉\norange\nmilk" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-mono focus:border-indigo-500 focus:outline-none"></textarea>' +
        '<p class="text-[11px] text-slate-500 mt-1">淨係貼英文字都得！系統會即時自動生成拼字方塊、漏字填空同聽音選擇題。</p>' +
        '</div>' +
        '<button data-action="save-quick-unit" class="tap-btn w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-sm">儲存新單元並開始用</button>' +
        '</div>';
    } else if (activeModalTab === 'json') {
      const units = getUnits();
      const exportPayload = JSON.stringify(
        {
          version: '1.1',
          subject: 'english_dictation',
          grade: 'P1',
          units: units
        },
        null,
        2
      );
      bodyEl.innerHTML =
        '<div class="space-y-4">' +
        '<div>' +
        '<div class="text-xs font-extrabold text-slate-700 mb-2">現有單元（' + units.length + ' 個）</div>' +
        '<div class="space-y-2 max-h-40 overflow-y-auto">' +
        units
          .map(function (u) {
            return (
              '<div class="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">' +
              '<span class="font-bold text-slate-800 truncate pr-2">' + escapeHtml(u.title) + ' (' + (u.words || []).length + ' 字)</span>' +
              '<button data-action="delete-unit" data-unit="' + escapeHtml(u.id) + '" class="tap-btn text-rose-600 font-bold hover:underline shrink-0">刪除</button>' +
              '</div>'
            );
          })
          .join('') +
        '</div></div>' +
        '<div>' +
        '<div class="flex items-center justify-between mb-1">' +
        '<span class="text-xs font-extrabold text-slate-700">english-syllabus.json（可直接放上 GitHub）</span>' +
        '<div class="flex gap-2">' +
        '<button data-action="copy-json" class="tap-btn text-xs font-bold text-indigo-600 bg-indigo-50 px-2.5 py-1 rounded-lg">複製 JSON</button>' +
        '<button data-action="download-json" class="tap-btn text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg">下載檔案</button>' +
        '</div></div>' +
        '<textarea id="json-editor" rows="7" class="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono focus:border-indigo-500 focus:outline-none">' +
        escapeHtml(exportPayload) +
        '</textarea>' +
        '<button data-action="import-json" class="tap-btn mt-2 w-full py-2.5 rounded-2xl bg-slate-800 hover:bg-slate-900 text-white font-extrabold text-xs">套用以上 JSON 詞庫</button>' +
        '</div></div>';
    } else {
      bodyEl.innerHTML =
        '<div class="space-y-4">' +
        '<div class="flex items-center justify-between p-3.5 rounded-2xl bg-slate-50 border border-slate-200">' +
        '<div><div class="text-sm font-extrabold text-slate-800">英文讀音口音</div><div class="text-xs text-slate-500">香港小學一般用英式 (en-GB)</div></div>' +
        '<div class="flex gap-1.5">' +
        '<button data-action="set-accent" data-accent="en-GB" class="tap-btn px-3 py-1.5 rounded-xl text-xs font-bold ' +
        (state.accent === 'en-GB' ? 'bg-indigo-600 text-white' : 'bg-white border border-slate-200 text-slate-600') +
        '">🇬🇧 英式</button>' +
        '<button data-action="set-accent" data-accent="en-US" class="tap-btn px-3 py-1.5 rounded-xl text-xs font-bold ' +
        (state.accent === 'en-US' ? 'bg-indigo-600 text-white' : 'bg-white border border-slate-200 text-slate-600') +
        '">🇺🇸 美式</button>' +
        '</div></div>' +

        '<div class="flex items-center justify-between p-3.5 rounded-2xl bg-slate-50 border border-slate-200">' +
        '<div><div class="text-sm font-extrabold text-slate-800">預設顯示中文意思</div><div class="text-xs text-slate-500">一路串英文一路認中文字（模擬考試可關）</div></div>' +
        '<button data-action="toggle-default-chinese" class="tap-btn px-4 py-1.5 rounded-xl text-xs font-bold ' +
        (state.showChineseByDefault ? 'bg-emerald-500 text-white' : 'bg-slate-200 text-slate-600') +
        '">' + (state.showChineseByDefault ? '已開啟' : '已關閉') + '</button>' +
        '</div>' +

        '<div class="flex items-center justify-between p-3.5 rounded-2xl bg-slate-50 border border-slate-200">' +
        '<div><div class="text-sm font-extrabold text-slate-800">轉題自動讀生字</div><div class="text-xs text-slate-500">一入新題自動讀出個字</div></div>' +
        '<button data-action="toggle-autospeak" class="tap-btn px-4 py-1.5 rounded-xl text-xs font-bold ' +
        (state.autoSpeak ? 'bg-emerald-500 text-white' : 'bg-slate-200 text-slate-600') +
        '">' + (state.autoSpeak ? '已開啟' : '已關閉') + '</button>' +
        '</div>' +

        '<div class="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-between gap-3">' +
        '<div><div class="text-sm font-extrabold text-rose-800">重設所有進度與詞庫</div><div class="text-xs text-rose-600">還原去預設 2nd Term 1st Dictation 並清空星星</div></div>' +
        (pendingResetConfirm
          ? '<button data-action="confirm-reset-all" class="tap-btn px-4 py-2 rounded-xl bg-rose-600 text-white font-extrabold text-xs">確定重設</button>'
          : '<button data-action="ask-reset-all" class="tap-btn px-4 py-2 rounded-xl bg-white border border-rose-300 text-rose-700 font-bold text-xs">重設</button>') +
        '</div>' +
        '</div>';
    }
  }

  // ---------- Event Handling ----------

  function handleClick(e) {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.getAttribute('data-action');

    switch (action) {
      case 'switch-subject':
        session = null;
        state.activeSubject = btn.getAttribute('data-subject');
        saveState();
        render();
        break;

      case 'select-unit':
        state.selectedUnitId = btn.getAttribute('data-unit');
        saveState();
        render();
        break;

      case 'toggle-preview': {
        const uid = btn.getAttribute('data-unit');
        state.previewUnitId = state.previewUnitId === uid ? null : uid;
        render();
        break;
      }

      case 'toggle-passage': {
        const uid = btn.getAttribute('data-unit');
        state.passageUnitId = state.passageUnitId === uid ? null : uid;
        render();
        break;
      }

      case 'speak-passage-all': {
        const uid = btn.getAttribute('data-unit');
        const unit = getUnits().find(function (u) { return u.id === uid; });
        if (unit && Array.isArray(unit.passage)) {
          const fullText = unit.passage.map(function (p) { return p.en; }).join(' ');
          speakEnglish(fullText, false);
        }
        break;
      }

      case 'speak-preview':
        speakEnglish(btn.getAttribute('data-word'), false);
        break;

      case 'speak-cantonese':
        speakCantonese(btn.getAttribute('data-text'));
        break;

      case 'select-mode':
        state.mode = btn.getAttribute('data-mode');
        saveState();
        render();
        break;

      case 'select-count': {
        const val = btn.getAttribute('data-count');
        state.roundCount = val === 'all' ? 'all' : Number(val);
        saveState();
        render();
        break;
      }

      case 'start-practice': {
        const units = getUnits();
        const unit = units.find(function (u) { return u.id === state.selectedUnitId; }) || units[0];
        if (unit) startSession(unit.words, unit.title);
        break;
      }

      case 'start-all-term': {
        const all = getAllWords();
        startSession(all, '🌟 2nd Term 1st Dictation 綜合大挑戰');
        break;
      }

      case 'start-mistakes':
        startSession(getMistakeWords(), '📌 錯題重溫練習');
        break;

      case 'exit-session':
        session = null;
        render();
        break;

      case 'speak-word':
        if (session) speakEnglish(session.questions[session.index].target, false);
        break;

      case 'speak-slow':
        if (session) speakEnglish(session.questions[session.index].target, true);
        break;

      case 'speak-sentence':
        if (session) {
          const sent = session.questions[session.index].item.sentence;
          if (sent) speakEnglish(sent, false);
        }
        break;

      case 'toggle-chinese':
        if (session) {
          session.showChinese = !session.showChinese;
          render();
        }
        break;

      case 'toggle-hint':
        if (session) {
          session.showHint = !session.showHint;
          render();
        }
        break;

      case 'pick-tile': {
        if (!session || (session.checked && session.isCorrect)) return;
        const q = session.questions[session.index];
        const tileId = btn.getAttribute('data-tile');
        const tile = q.tiles.find(function (t) { return t.id === tileId && !t.used; });
        if (!tile) return;
        const emptyIdx = session.placed.findIndex(function (s) { return s === null; });
        if (emptyIdx === -1) return;
        tile.used = true;
        session.placed[emptyIdx] = { tileId: tile.id, char: tile.char };
        session.checked = false;
        window.DictationEngine.SoundFX.playTap();
        render();
        break;
      }

      case 'remove-slot': {
        if (!session || (session.checked && session.isCorrect)) return;
        const idx = Number(btn.getAttribute('data-slot'));
        const placed = session.placed[idx];
        if (!placed || placed.given || placed.space) return;
        const q = session.questions[session.index];
        const tile = q.tiles.find(function (t) { return t.id === placed.tileId; });
        if (tile) tile.used = false;
        session.placed[idx] = null;
        session.checked = false;
        window.DictationEngine.SoundFX.playTap();
        render();
        break;
      }

      case 'clear-slots': {
        if (!session) return;
        const q = session.questions[session.index];
        q.tiles.forEach(function (t) { t.used = false; });
        session.placed = session.placed.map(function (s) {
          if (s && (s.given || s.space)) return s;
          return null;
        });
        session.checked = false;
        render();
        break;
      }

      case 'pick-choice': {
        if (!session || (session.checked && session.isCorrect)) return;
        const q = session.questions[session.index];
        const picked = btn.getAttribute('data-word');
        if (picked.toLowerCase() === q.target.toLowerCase()) {
          handleCorrect(q);
        } else {
          handleWrong(q);
        }
        break;
      }

      case 'check-answer': {
        if (!session) return;
        const q = session.questions[session.index];
        let userAnswer = '';
        if (q.mode === 'tiles' || q.mode === 'missing') {
          userAnswer = session.placed.map(function (s) { return s ? s.char : ''; }).join('');
        } else if (q.mode === 'dictation') {
          const inp = document.getElementById('dictation-input');
          userAnswer = inp ? inp.value.trim() : session.inputText.trim();
          session.inputText = userAnswer;
        }
        if (!userAnswer) {
          showToast('請先輸入或拼出答案！', 'error');
          return;
        }
        if (userAnswer.toLowerCase() === q.target.toLowerCase()) {
          handleCorrect(q);
        } else {
          handleWrong(q);
        }
        break;
      }

      case 'reveal-paper':
        if (session) {
          session.paperRevealed = true;
          render();
        }
        break;

      case 'self-mark-correct':
        if (session) handleCorrect(session.questions[session.index]);
        break;

      case 'self-mark-wrong':
        if (session) {
          const q = session.questions[session.index];
          session.attemptsOnCurrent += 1;
          session.streak = 0;
          recordResult(q.target, false);
          session.results.push({ item: q.item, correct: false });
          window.DictationEngine.SoundFX.playWrong();
          nextQuestion();
        }
        break;

      case 'retry-question': {
        if (!session) return;
        const q = session.questions[session.index];
        session.checked = false;
        if (q.mode === 'tiles' || q.mode === 'missing') {
          q.tiles.forEach(function (t) { t.used = false; });
          session.placed = session.placed.map(function (s) {
            if (s && (s.given || s.space)) return s;
            return null;
          });
        } else if (q.mode === 'dictation') {
          session.inputText = '';
        }
        render();
        speakEnglish(q.target, true);
        break;
      }

      case 'next-question':
        nextQuestion();
        break;

      case 'restart-same':
        if (session) startSession(session.sourceWords, session.unitTitle);
        break;

      case 'retry-missed-round':
        if (session) {
          const missed = session.results.filter(function (r) { return !r.correct; }).map(function (r) { return r.item; });
          if (missed.length > 0) startSession(missed, '📌 今次錯字重練');
        }
        break;

      case 'toggle-mute':
        state.muted = !state.muted;
        saveState();
        render();
        break;

      case 'open-parent':
        openParentModal();
        break;

      case 'close-parent':
        closeParentModal();
        break;

      case 'modal-tab':
        activeModalTab = btn.getAttribute('data-tab');
        pendingResetConfirm = false;
        renderParentModalBody();
        break;

      case 'save-quick-unit': {
        const titleInput = document.getElementById('quick-unit-title');
        const wordsInput = document.getElementById('quick-words-input');
        const title = titleInput ? titleInput.value.trim() : '';
        const parsedWords = window.DictationEngine.parseQuickText(wordsInput ? wordsInput.value : '');
        if (!title) {
          showToast('請輸入單元名稱（例如：Unit 1）', 'error');
          return;
        }
        if (parsedWords.length === 0) {
          showToast('請至少貼入 1 個英文生字', 'error');
          return;
        }
        const currentUnits = getUnits().slice();
        const newUnit = {
          id: 'unit-' + Date.now(),
          title: title,
          subtitle: '家長自訂單元（即時生成練習）',
          words: parsedWords
        };
        currentUnits.unshift(newUnit);
        state.customUnits = currentUnits;
        state.selectedUnitId = newUnit.id;
        saveState();
        closeParentModal();
        session = null;
        render();
        showToast('已加入「' + title + '」（共 ' + parsedWords.length + ' 個字）！', 'success');
        break;
      }

      case 'delete-unit': {
        const uid = btn.getAttribute('data-unit');
        const remaining = getUnits().filter(function (u) { return u.id !== uid; });
        if (remaining.length === 0) {
          showToast('最少要保留 1 個單元', 'error');
          return;
        }
        state.customUnits = remaining;
        if (state.selectedUnitId === uid) state.selectedUnitId = remaining[0].id;
        saveState();
        renderParentModalBody();
        render();
        showToast('已刪除單元', 'info');
        break;
      }

      case 'copy-json': {
        const ta = document.getElementById('json-editor');
        if (!ta) return;
        const text = ta.value;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(
            function () { showToast('已複製 JSON！可以貼落 GitHub repo', 'success'); },
            function () {
              ta.select();
              document.execCommand('copy');
              showToast('已複製 JSON！', 'success');
            }
          );
        } else {
          ta.select();
          document.execCommand('copy');
          showToast('已複製 JSON！', 'success');
        }
        break;
      }

      case 'download-json': {
        const ta = document.getElementById('json-editor');
        if (!ta) return;
        const blob = new Blob([ta.value], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'english-syllabus.json';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        showToast('已下載 english-syllabus.json', 'success');
        break;
      }

      case 'import-json': {
        const ta = document.getElementById('json-editor');
        if (!ta) return;
        try {
          const parsed = JSON.parse(ta.value);
          if (!parsed || !Array.isArray(parsed.units) || parsed.units.length === 0) {
            showToast('JSON 格式需要包含 units 陣列', 'error');
            return;
          }
          state.customUnits = parsed.units;
          state.selectedUnitId = parsed.units[0].id;
          saveState();
          closeParentModal();
          session = null;
          render();
          showToast('已更新詞庫！', 'success');
        } catch (err) {
          showToast('JSON 語法有錯，請檢查括號同逗號', 'error');
        }
        break;
      }

      case 'set-accent':
        state.accent = btn.getAttribute('data-accent');
        saveState();
        renderParentModalBody();
        speakEnglish('Hello! Ready for English dictation.', false);
        break;

      case 'toggle-default-chinese':
        state.showChineseByDefault = !state.showChineseByDefault;
        saveState();
        renderParentModalBody();
        break;

      case 'toggle-autospeak':
        state.autoSpeak = !state.autoSpeak;
        saveState();
        renderParentModalBody();
        break;

      case 'ask-reset-all':
        pendingResetConfirm = true;
        renderParentModalBody();
        break;

      case 'confirm-reset-all':
        state = Object.assign({}, DEFAULT_STATE);
        saveState();
        session = null;
        closeParentModal();
        render();
        showToast('已重設所有進度與預設詞庫', 'info');
        break;
    }
  }

  function handleInput(e) {
    if (e.target && e.target.id === 'dictation-input' && session) {
      session.inputText = e.target.value;
    }
  }

  function handleKeyDown(e) {
    if (e.key === 'Enter' && e.target && e.target.id === 'dictation-input' && session && !session.checked) {
      const checkBtn = document.querySelector('[data-action="check-answer"]');
      if (checkBtn) checkBtn.click();
    }
  }

  function init() {
    document.addEventListener('click', handleClick);
    document.addEventListener('input', handleInput);
    document.addEventListener('keydown', handleKeyDown);

    if (window.__INITIAL_SYLLABUS__) {
      syllabus = window.__INITIAL_SYLLABUS__;
      render();
      return;
    }

    fetch('./data/english-syllabus.json')
      .then(function (res) { return res.json(); })
      .then(function (data) {
        syllabus = data;
        render();
      })
      .catch(function () {
        syllabus = { units: [] };
        render();
      });
  }

  window.addEventListener('DOMContentLoaded', init);
})();

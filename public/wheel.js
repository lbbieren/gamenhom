(() => {
  const Hub = window.GameHub;
  if (!Hub) return;

  const $ = (id) => document.getElementById(id);

  const whTopBar = $('whTopBar');
  const viewWhGame = $('viewWhGame');
  const canvas = $('whCanvas');
  const ctx = canvas ? canvas.getContext('2d') : null;
  const pointerEl = $('whPointer');
  const textarea = $('whTextarea');
  const modalWinner = $('modalWhWinner');
  const winnerNameEl = $('whWinnerName');
  const confettiCanvas = $('whConfettiCanvas');
  const confettiCtx = confettiCanvas ? confettiCanvas.getContext('2d') : null;

  if (!canvas || !ctx) return;

  // Classic vibrant Wheel of Names palette (Blue, Red, Gold, Green + extra lively shades)
  const PALETTE = [
    '#3369e8',
    '#d50f25',
    '#eeb211',
    '#009925',
    '#8e24aa',
    '#f4511e',
    '#00acc1',
    '#e91e63',
  ];

  const PRESETS = {
    names: ['Minh', 'Hùng', 'Thảo', 'Lan', 'Nam', 'Linh', 'Quân', 'Trang'],
    food: ['Phở bò', 'Bún đậu mắm tôm', 'Cơm tấm', 'Lẩu Thái', 'Bánh mì', 'Bún chả', 'Mì cay', 'Gà rán'],
    party: ['Uống 100%', 'Uống 50%', 'Hát 1 bài', 'Kể bí mật', 'Chỉ định 1 người uống', 'Thoát nạn!', 'Đố vui 1 câu', 'Làm 10 cái chống đẩy'],
  };

  const STORAGE_KEY = 'gn_wheel_entries_v1';

  let entries = [];
  let removedEntries = [];
  let results = [];
  let currentAngle = 0; // radians
  let isSpinning = false;
  let lastWinnerIndex = -1;
  let lastWinnerText = '';
  let spinRaf = null;
  let confettiRaf = null;
  let idleRaf = null;

  // Load saved entries or default Vietnamese sample list
  function initEntries() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved && saved.trim()) {
        textarea.value = saved;
      } else {
        textarea.value = PRESETS.names.join('\n');
      }
    } catch (_) {
      textarea.value = PRESETS.names.join('\n');
    }
    syncEntriesFromTextarea(false);
  }

  function secureRandomFloat() {
    if (window.crypto && window.crypto.getRandomValues) {
      const buf = new Uint32Array(1);
      window.crypto.getRandomValues(buf);
      return buf[0] / 4294967296;
    }
    return Math.random();
  }

  function secureRandInt(max) {
    return Math.floor(secureRandomFloat() * max);
  }

  function syncEntriesFromTextarea(save = true) {
    entries = textarea.value
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (save) {
      try {
        localStorage.setItem(STORAGE_KEY, textarea.value);
      } catch (_) {}
    }
    $('whEntryCountBadge').textContent = `${entries.length} mục`;
    $('whTabEntriesCount').textContent = String(entries.length);
    $('btnWhRestore').classList.toggle('hidden', removedEntries.length === 0);
    drawWheel();
  }

  function getSliceColor(index, total) {
    const baseLen = total <= 4 ? 4 : PALETTE.length;
    let colorIdx = index % baseLen;
    // Avoid first and last slice sharing the exact same color
    if (index === total - 1 && total > 1 && colorIdx === 0) {
      colorIdx = 1;
    }
    return PALETTE[colorIdx];
  }

  function drawWheel() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = Math.max(300, Math.round(canvas.clientWidth || 460));
    const targetPx = Math.round(size * dpr);
    if (canvas.width !== targetPx || canvas.height !== targetPx) {
      canvas.width = targetPx;
      canvas.height = targetPx;
    }

    const cx = targetPx / 2;
    const cy = targetPx / 2;
    const radius = targetPx * 0.47;

    ctx.clearRect(0, 0, targetPx, targetPx);

    const list = entries.length > 0 ? entries : ['Thêm mục vào danh sách'];
    const n = list.length;
    const arc = (Math.PI * 2) / n;

    // Outer metallic gold rim
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius + targetPx * 0.018, 0, Math.PI * 2);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.lineWidth = targetPx * 0.008;
    ctx.strokeStyle = '#e6b85c';
    ctx.stroke();
    ctx.restore();

    for (let i = 0; i < n; i++) {
      const start = currentAngle + i * arc;
      const end = start + arc;
      const fill = entries.length > 0 ? getSliceColor(i, n) : '#334155';

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, radius, start, end);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();

      ctx.lineWidth = Math.max(1.5, targetPx * 0.003);
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.stroke();

      // Label text along the slice radius
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(start + arc / 2);
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';

      const isLightSlice = fill === '#eeb211';
      ctx.fillStyle = isLightSlice ? '#1a1203' : '#ffffff';
      const fontSize = Math.max(
        11 * dpr,
        Math.min(24 * dpr, (radius * 0.72) / Math.max(n * 0.36, 2.2))
      );
      ctx.font = `800 ${Math.round(fontSize)}px "Segoe UI", system-ui, sans-serif`;

      let label = list[i];
      const maxTextWidth = radius * 0.66;
      while (ctx.measureText(label).width > maxTextWidth && label.length > 3) {
        label = label.slice(0, -2) + '…';
      }

      if (!isLightSlice) {
        ctx.shadowColor = 'rgba(0,0,0,0.45)';
        ctx.shadowBlur = 3 * dpr;
      }
      ctx.fillText(label, radius * 0.91, 0);
      ctx.restore();
    }

    // Small white pegs along slice boundaries
    const pegR = Math.max(2.5, targetPx * 0.0085);
    for (let i = 0; i < n; i++) {
      const a = currentAngle + i * arc;
      const px = cx + Math.cos(a) * (radius - pegR * 1.4);
      const py = cy + Math.sin(a) * (radius - pegR * 1.4);
      ctx.beginPath();
      ctx.arc(px, py, pegR, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.stroke();
    }
  }

  function getIndexAtPointer(angle, count) {
    if (count <= 0) return -1;
    const arc = (Math.PI * 2) / count;
    // Pointer is at angle 0 (right edge, 3 o'clock)
    const normalized = (((-angle) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    return Math.floor(normalized / arc) % count;
  }

  function triggerPointerTick() {
    Hub.sfx.tick();
    pointerEl.classList.add('tick');
    clearTimeout(pointerEl._t);
    pointerEl._t = setTimeout(() => pointerEl.classList.remove('tick'), 65);
  }

  function spinWheel() {
    if (isSpinning) return;
    if (entries.length < 2) {
      Hub.showToast('Vui lòng nhập ít nhất 2 mục để quay!');
      textarea.focus();
      return;
    }

    isSpinning = true;
    $('btnWhSpin').disabled = true;
    $('btnWhCenterSpin').disabled = true;

    const startAngle = currentAngle;
    // 6 to 10 full rotations + cryptographically uniform random landing angle
    const extraSpins = 6 + secureRandomFloat() * 4;
    const randomOffset = secureRandomFloat() * Math.PI * 2;
    const totalDelta = extraSpins * Math.PI * 2 + randomOffset;
    const duration = 5200 + secureRandomFloat() * 1400; // 5.2s - 6.6s
    const startTime = performance.now();

    let prevSliceIdx = getIndexAtPointer(currentAngle, entries.length);

    function step(now) {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / duration);
      // Quintic ease-out for super natural Wheel-of-Names suspense at the end
      const eased = 1 - Math.pow(1 - t, 4.4);
      currentAngle = startAngle + totalDelta * eased;

      const sliceIdx = getIndexAtPointer(currentAngle, entries.length);
      if (sliceIdx !== prevSliceIdx) {
        prevSliceIdx = sliceIdx;
        triggerPointerTick();
      }

      drawWheel();

      if (t < 1) {
        spinRaf = requestAnimationFrame(step);
      } else {
        isSpinning = false;
        $('btnWhSpin').disabled = false;
        $('btnWhCenterSpin').disabled = false;
        const winIdx = getIndexAtPointer(currentAngle, entries.length);
        onSpinFinished(winIdx);
      }
    }

    spinRaf = requestAnimationFrame(step);
  }

  function onSpinFinished(winIdx) {
    if (winIdx < 0 || winIdx >= entries.length) return;
    lastWinnerIndex = winIdx;
    lastWinnerText = entries[winIdx];
    results.unshift({ text: lastWinnerText, time: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) });
    renderResults();

    winnerNameEl.textContent = lastWinnerText;
    modalWinner.classList.remove('hidden');
    Hub.sfx.win();
    launchConfetti();
  }

  function renderResults() {
    $('whTabResultsCount').textContent = String(results.length);
    const listEl = $('whResultsList');
    if (results.length === 0) {
      listEl.innerHTML = '<div class="muted" style="text-align:center;padding:24px 8px">Chưa có kết quả nào — hãy bấm Quay!</div>';
      return;
    }
    listEl.innerHTML = '';
    results.forEach((r, idx) => {
      const row = document.createElement('div');
      row.className = 'wh-result-item';
      row.innerHTML = `<span><span class="wh-result-idx">#${results.length - idx}</span> ${escapeHtml(r.text)}</span><span class="muted" style="font-size:0.74rem">${r.time}</span>`;
      listEl.appendChild(row);
    });
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  // Confetti celebration on winner modal
  function launchConfetti() {
    if (!confettiCanvas || !confettiCtx) return;
    cancelAnimationFrame(confettiRaf);
    confettiCanvas.width = window.innerWidth;
    confettiCanvas.height = window.innerHeight;

    const pieces = Array.from({ length: 90 }, () => ({
      x: Math.random() * confettiCanvas.width,
      y: -20 - Math.random() * confettiCanvas.height * 0.4,
      w: 6 + Math.random() * 6,
      h: 8 + Math.random() * 8,
      vx: (Math.random() - 0.5) * 3.5,
      vy: 2.8 + Math.random() * 4.2,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.2,
      color: PALETTE[Math.floor(Math.random() * PALETTE.length)],
    }));

    const start = performance.now();
    function frame(now) {
      confettiCtx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
      const elapsed = now - start;
      for (const p of pieces) {
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vrot;
        confettiCtx.save();
        confettiCtx.translate(p.x, p.y);
        confettiCtx.rotate(p.rot);
        confettiCtx.fillStyle = p.color;
        confettiCtx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        confettiCtx.restore();
      }
      if (elapsed < 3400 && !modalWinner.classList.contains('hidden')) {
        confettiRaf = requestAnimationFrame(frame);
      } else {
        confettiCtx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
      }
    }
    confettiRaf = requestAnimationFrame(frame);
  }

  function closeWinnerModal() {
    modalWinner.classList.add('hidden');
    cancelAnimationFrame(confettiRaf);
  }

  function hideAll() {
    cancelAnimationFrame(spinRaf);
    cancelAnimationFrame(confettiRaf);
    cancelAnimationFrame(idleRaf);
    isSpinning = false;
    whTopBar.classList.add('hidden');
    viewWhGame.classList.add('hidden');
    modalWinner.classList.add('hidden');
  }

  function open() {
    $('viewHub').classList.add('hidden');
    $('viewHome').classList.add('hidden');
    whTopBar.classList.remove('hidden');
    viewWhGame.classList.remove('hidden');
    history.replaceState(null, '', '/?game=wheel');
    drawWheel();
  }

  window.WheelApp = { open, hideAll };

  // Event bindings
  $('btnWhBackHub').addEventListener('click', () => {
    hideAll();
    Hub.returnToHub();
  });

  $('btnWhSound').addEventListener('click', () => {
    const on = Hub.toggleSound();
    Hub.showToast(on ? 'Đã bật âm thanh' : 'Đã tắt âm thanh');
  });

  $('btnWhFullscreen').addEventListener('click', () => Hub.toggleFullscreen(false));

  $('btnWhSpin').addEventListener('click', spinWheel);
  $('btnWhCenterSpin').addEventListener('click', spinWheel);
  canvas.addEventListener('click', spinWheel);

  textarea.addEventListener('input', () => syncEntriesFromTextarea(true));

  // Tabs
  $('tabWhEntries').addEventListener('click', () => {
    $('tabWhEntries').classList.add('active');
    $('tabWhResults').classList.remove('active');
    $('whPaneEntries').classList.remove('hidden');
    $('whPaneResults').classList.add('hidden');
  });
  $('tabWhResults').addEventListener('click', () => {
    $('tabWhResults').classList.add('active');
    $('tabWhEntries').classList.remove('active');
    $('whPaneResults').classList.remove('hidden');
    $('whPaneEntries').classList.add('hidden');
  });

  // Toolbar actions
  $('btnWhShuffle').addEventListener('click', () => {
    if (entries.length < 2) return;
    const arr = entries.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = secureRandInt(i + 1);
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    textarea.value = arr.join('\n');
    syncEntriesFromTextarea(true);
    Hub.sfx.select();
  });

  $('btnWhSort').addEventListener('click', () => {
    if (entries.length < 2) return;
    const sorted = entries.slice().sort((a, b) => a.localeCompare(b, 'vi'));
    textarea.value = sorted.join('\n');
    syncEntriesFromTextarea(true);
    Hub.sfx.select();
  });

  $('btnWhClear').addEventListener('click', () => {
    if (entries.length > 0) removedEntries = [...entries, ...removedEntries];
    textarea.value = '';
    syncEntriesFromTextarea(true);
  });

  $('btnWhRestore').addEventListener('click', () => {
    if (removedEntries.length === 0) return;
    const merged = [...entries, ...removedEntries];
    removedEntries = [];
    textarea.value = merged.join('\n');
    syncEntriesFromTextarea(true);
    Hub.showToast('Đã khôi phục các mục đã xóa!');
  });

  document.querySelectorAll('.wh-preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.preset;
      if (!PRESETS[key]) return;
      removedEntries = [];
      textarea.value = PRESETS[key].join('\n');
      syncEntriesFromTextarea(true);
      Hub.sfx.select();
    });
  });

  $('btnWhSortResults').addEventListener('click', () => {
    results.sort((a, b) => a.text.localeCompare(b.text, 'vi'));
    renderResults();
  });

  $('btnWhClearResults').addEventListener('click', () => {
    results = [];
    renderResults();
  });

  // Winner modal actions
  $('btnWhWinnerClose').addEventListener('click', closeWinnerModal);
  $('btnWhWinnerCloseX').addEventListener('click', closeWinnerModal);
  $('btnWhWinnerRemove').addEventListener('click', () => {
    if (lastWinnerIndex >= 0 && lastWinnerIndex < entries.length) {
      const [removed] = entries.splice(lastWinnerIndex, 1);
      removedEntries.push(removed);
      textarea.value = entries.join('\n');
      syncEntriesFromTextarea(true);
      Hub.showToast(`Đã xóa "${removed}" khỏi vòng quay.`);
    }
    closeWinnerModal();
  });

  window.addEventListener('resize', () => {
    if (!viewWhGame.classList.contains('hidden')) drawWheel();
  });

  initEntries();

  // Direct link support (?game=wheel)
  const params = new URLSearchParams(window.location.search);
  if (params.get('game') === 'wheel') {
    open();
  }
})();

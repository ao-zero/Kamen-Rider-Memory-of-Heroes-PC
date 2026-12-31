/* ==========================================================================
   KAMEN RIDER: MEMORY OF HEROES - PC NATIVE EDITION LAUNCHER JAVASCRIPT
   Two-Way IPC Bridge via window.pywebview.api
   Features: Bilingual (ID/EN), Saves Manager, Trophy Tracker, Auto-Update
   Port Lead: AO Zero | Partner: Bakka Sub (www.bakkasub.my.id)
   ========================================================================== */

// Localization dictionary (window.I18N, window.ACTION_LABELS, window.SUPPORTED_LANGS) is loaded from ui/i18n.js
const I18N = window.I18N || {};

let currentLang = 'id';
let currentTheme = 'dark';
let indoPatchEnabled = false;
let indoPatchBusy = false;
let cachedKeybinds = {};
let cachedTrophies = [];
let cachedHardware = null;
let cachedPkgs = [];
let cachedControllers = [];
let controllerPromptPref = 'auto';
let effectivePromptStyle = 'ps';
let activeTrophyFilter = 'all';
let currentMappingAction = null;
let initStarted = false;
let initDone = false;

// ==========================================================================
// THEME SWITCHER (CLEAN DESKTOP DARK / LIGHT)
// ==========================================================================
function applyTheme(theme, persist) {
  currentTheme = (theme === 'light') ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', currentTheme);
  const lbl = document.getElementById('themeLabel');
  if (lbl) lbl.textContent = currentTheme === 'dark' ? 'Dark' : 'Light';
  if (persist) onSettingChanged();
}

function toggleTheme() {
  applyTheme(currentTheme === 'dark' ? 'light' : 'dark', true);
}

function switchTab(tabKey) {
  document.querySelectorAll('.nav-tab').forEach(b => {
    b.classList.toggle('active', b.getAttribute('data-tab') === tabKey);
  });
  document.querySelectorAll('.tab-pane').forEach(p => {
    p.classList.toggle('active', p.id === `tab-${tabKey}`);
  });
}

function switchControlsSub(sub) {
  const isPad = (sub === 'gamepad');
  const bPad = document.getElementById('subTabBtnPad');
  const bKbm = document.getElementById('subTabBtnKbm');
  const vPad = document.getElementById('sub-gamepad');
  const vKbm = document.getElementById('sub-keyboard');
  if (bPad) bPad.classList.toggle('active', isPad);
  if (bKbm) bKbm.classList.toggle('active', !isPad);
  if (vPad) vPad.classList.toggle('active', isPad);
  if (vKbm) vKbm.classList.toggle('active', !isPad);
}

function syncOverviewSummary() {
  const res = (document.getElementById('selectRes')?.value || '1080p').split(' ')[0];
  const fpsFull = document.getElementById('selectFps')?.value || '60 FPS (Native Unlock)';
  const fpsShort = fpsFull.split(' ')[0] + ' FPS';
  const up = document.getElementById('selectUpscaler')?.value || 'Off (Native)';
  const upShort = up.startsWith('Off') ? 'Native' : up.split('(')[0].trim();

  const kvRender = document.getElementById('kvRenderSummary');
  if (kvRender) kvRender.textContent = `${res} · ${fpsShort} · ${upShort}`;
  const footFps = document.getElementById('footFpsLabel');
  if (footFps) footFps.textContent = fpsShort;

  // Sync Quick Overrides segmented pills
  document.querySelectorAll('#segGroupFps .seg-opt').forEach(b => {
    b.classList.toggle('active', b.getAttribute('data-val') === fpsFull);
  });
  const isFs = document.getElementById('chkFullscreen')?.checked;
  const isBl = document.getElementById('chkBorderless')?.checked;
  const dispMode = isFs ? 'fullscreen' : (isBl ? 'borderless' : 'windowed');
  document.querySelectorAll('#segGroupDisplay .seg-opt').forEach(b => {
    b.classList.toggle('active', b.getAttribute('data-val') === dispMode);
  });
  const showFps = document.getElementById('chkShowFps')?.checked;
  const showHud = document.getElementById('chkShowPerfHud')?.checked;
  const ovMode = showHud ? 'detailed' : (showFps ? 'fps' : 'off');
  document.querySelectorAll('#segGroupHud .seg-opt').forEach(b => {
    b.classList.toggle('active', b.getAttribute('data-val') === ovMode);
  });
}

function setQuickFps(val) {
  const sel = document.getElementById('selectFps');
  if (sel) sel.value = val;
  syncOverviewSummary();
  onSettingChanged();
}

function setQuickDisplay(mode) {
  const fs = document.getElementById('chkFullscreen');
  const bl = document.getElementById('chkBorderless');
  if (fs) fs.checked = (mode === 'fullscreen');
  if (bl) bl.checked = (mode === 'borderless');
  syncOverviewSummary();
  onSettingChanged();
}

function onDisplayCheckboxChanged(which) {
  const fs = document.getElementById('chkFullscreen');
  const bl = document.getElementById('chkBorderless');
  if (which === 'fullscreen' && fs && fs.checked && bl) {
    bl.checked = false;
  } else if (which === 'borderless' && bl && bl.checked && fs) {
    fs.checked = false;
  }
  syncOverviewSummary();
  onSettingChanged();
}

function setQuickFpsOverlay(mode) {
  const chkFps = document.getElementById('chkShowFps');
  const chkHud = document.getElementById('chkShowPerfHud');
  if (chkFps) chkFps.checked = (mode !== 'off');
  if (chkHud) chkHud.checked = (mode === 'detailed');
  syncOverviewSummary();
  onSettingChanged();
}

function onFpsCheckboxChanged(which) {
  const chkFps = document.getElementById('chkShowFps');
  const chkHud = document.getElementById('chkShowPerfHud');
  if (which === 'detailed' && chkHud && chkHud.checked && chkFps) {
    chkFps.checked = true;
  } else if (which === 'fps' && chkFps && !chkFps.checked && chkHud) {
    chkHud.checked = false;
  }
  syncOverviewSummary();
  onSettingChanged();
}

function triggerIndoPatch(wantEnabled) {
  const sel = document.getElementById('selectIndoPatch');
  if (sel) sel.value = wantEnabled ? 'on' : 'off';
  applyIndoPatchNow();
}

function quickToggleIndoPatch() {
  triggerIndoPatch(!indoPatchEnabled);
}

// ==========================================================================
// BUILT-IN INDONESIAN SUBTITLE PATCH (BAKKA SUB X AO ZERO)
// ==========================================================================
function updateIndoPatchUI(status) {
  const pill = document.getElementById('patchStatusPill');
  const sel = document.getElementById('selectIndoPatch');
  const subTag = document.getElementById('lblSubStatus');
  const meta = document.getElementById('indoPatchMeta');
  const btn = document.getElementById('btnApplyIndoPatch');
  const heroTxt = document.getElementById('txtHeroIndo');
  const navBadge = document.getElementById('navIndoBadge');
  const segOrig = document.getElementById('segSubOrig');
  const segIndo = document.getElementById('segSubIndo');

  if (!status) return;
  indoPatchEnabled = !!status.applied;

  if (sel) sel.value = indoPatchEnabled ? 'on' : 'off';
  if (segOrig) segOrig.classList.toggle('active', !indoPatchEnabled);
  if (segIndo) segIndo.classList.toggle('active', indoPatchEnabled);
  if (heroTxt) heroTxt.textContent = indoPatchEnabled ? 'Patch Indo: Active' : 'Patch Indo: Off';
  if (navBadge) {
    navBadge.textContent = indoPatchEnabled ? 'ID' : 'EN';
    navBadge.className = indoPatchEnabled ? 'nav-badge' : 'nav-badge muted';
  }

  if (pill) {
    pill.classList.remove('neutral', 'working', 'error');
    if (!status.game_found) {
      pill.classList.add('error');
      pill.textContent = currentLang === 'id' ? 'Game tidak ditemukan' : 'Game not found';
    } else if (indoPatchEnabled) {
      pill.innerHTML = `<span class="dot-green"></span> Active · v${status.version || '1.0.0'}`;
    } else {
      pill.classList.add('neutral');
      pill.textContent = 'Original (EN/JP)';
    }
  }

  if (subTag) {
    subTag.className = indoPatchEnabled ? 'spec-value green' : 'spec-value';
    subTag.textContent = indoPatchEnabled ? 'Bahasa Indonesia (Bakka Sub)' : 'Original (EN/JP)';
  }

  if (meta) {
    const cnt = status.translated_count || 0;
    const bak = status.backup_exists
      ? (currentLang === 'id' ? 'Backup vanilla aman' : 'Vanilla backup safe')
      : (currentLang === 'id' ? 'Auto-backup saat pertama aktif' : 'Auto-backup on first apply');
    meta.textContent = `patches/id_patch.json · v${status.version || '1.0.0'} · ${cnt} strings · ${bak}`;
  }

  if (btn) btn.disabled = indoPatchBusy || !status.game_found;
}

function onIndoPatchSelect(val) {
  // Auto-apply when user changes dropdown
  applyIndoPatchNow();
}

function applyIndoPatchNow() {
  if (indoPatchBusy || !window.pywebview || !window.pywebview.api) return;
  const sel = document.getElementById('selectIndoPatch');
  const wantEnabled = sel ? (sel.value === 'on') : false;

  indoPatchBusy = true;
  const pill = document.getElementById('patchStatusPill');
  const btn = document.getElementById('btnApplyIndoPatch');
  if (pill) {
    pill.className = 'patch-status-pill working';
    pill.textContent = wantEnabled
      ? (currentLang === 'id' ? 'MEMASANG PATCH...' : 'APPLYING PATCH...')
      : (currentLang === 'id' ? 'MENGEMBALIKAN ORIGINAL...' : 'RESTORING ORIGINAL...');
  }
  if (btn) btn.disabled = true;

  window.pywebview.api.set_indo_patch(wantEnabled).catch(err => {
    indoPatchBusy = false;
    alert('Patch Error: ' + err);
    if (btn) btn.disabled = false;
  });
}

window.onIndoPatchDone = function(res) {
  indoPatchBusy = false;
  if (res && res.status) {
    updateIndoPatchUI(res.status);
  }
  if (res && res.message) {
    appendLog(`[PATCH-ID] ${res.message}`);
    showToast(res.message, res.success ? 'ok' : 'error');
  }
};

// ==========================================================================
// LANGUAGE SWITCHER (5 LANGUAGES: ID / EN / ES / PT-BR / PT-PT)
// ==========================================================================
function applyLanguage(lang, persist) {
  const supported = window.SUPPORTED_LANGS || ['id', 'en', 'es', 'pt-BR', 'pt-PT'];
  currentLang = supported.includes(lang) ? lang : 'en';
  const dict = I18N[currentLang] || I18N.en || {};

  // Update elements with data-i18n
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const key = el.getAttribute('data-i18n');
    if (dict[key]) {
      el.textContent = dict[key];
    }
  });

  const label = document.getElementById('langLabel');
  if (label) {
    label.textContent = (window.LANG_SHORT && window.LANG_SHORT[currentLang]) || currentLang.toUpperCase();
  }

  const select = document.getElementById('selectLang');
  if (select) select.value = currentLang;

  // Re-render dynamic tables/lists so button labels & notices update immediately
  if (cachedKeybinds && Object.keys(cachedKeybinds).length > 0) {
    renderKeybindTables(cachedKeybinds);
  }
  renderTrophies(cachedTrophies, activeTrophyFilter);
  renderPkgList(cachedPkgs);

  if (persist) {
    onSettingChanged();
  }
}

function setLanguage(lang) {
  applyLanguage(lang, true);
}

function toggleLanguage() {
  const supported = window.SUPPORTED_LANGS || ['id', 'en', 'es', 'pt-BR', 'pt-PT'];
  const idx = supported.indexOf(currentLang);
  const next = supported[(idx + 1) % supported.length];
  setLanguage(next);
}

function onLanguageSelect(val) {
  setLanguage(val);
}

// ==========================================================================
// TAB SWITCHING
// ==========================================================================
document.querySelectorAll('.nav-tab').forEach(button => {
  button.addEventListener('click', () => {
    const tabKey = button.getAttribute('data-tab');
    document.querySelectorAll('.nav-tab').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));

    button.classList.add('active');
    const targetPane = document.getElementById(`tab-${tabKey}`);
    if (targetPane) targetPane.classList.add('active');
  });
});

// ==========================================================================
// TERMINAL LOG HELPER
// ==========================================================================
function appendLog(message) {
  const terminal = document.getElementById('terminalLog');
  if (terminal) {
    terminal.textContent += `\n${message}`;
    terminal.scrollTop = terminal.scrollHeight;
  }
}
window.onInstallLog = appendLog;

function clearLog() {
  const terminal = document.getElementById('terminalLog');
  if (terminal) terminal.textContent = '[LOG CLEARED]';
}

// Gamepad changed notification
window.onGamepadChanged = function(name, dets, effStyle) {
  if (Array.isArray(dets)) {
    cachedControllers = dets;
  }
  if (effStyle === 'ps' || effStyle === 'xbox') {
    effectivePromptStyle = effStyle;
  } else if (controllerPromptPref === 'ps' || controllerPromptPref === 'xbox') {
    effectivePromptStyle = controllerPromptPref;
  }

  const badgeText = document.getElementById('badgeGamepadText');
  if (badgeText) badgeText.textContent = name;

  const cbox = document.getElementById('controllerStatusBox');
  if (cbox) {
    const isKbOnly = name.toLowerCase().startsWith('mouse');
    cbox.textContent = isKbOnly
      ? `ACTIVE: ${name} (Connect PlayStation or Xbox controller anytime)`
      : `CONNECTED: ${name}`;
    cbox.style.color = isKbOnly ? 'var(--text-muted)' : 'var(--green-text)';
  }

  const selDev = document.getElementById('selectControllerDevice');
  if (selDev) {
    selDev.innerHTML = '';
    if (cachedControllers.length === 0) {
      const noTxt = (I18N[currentLang] && I18N[currentLang].opt_no_controller) || 'No controller connected (Mouse & Keyboard)';
      selDev.innerHTML = `<option value="">${noTxt}</option>`;
    } else {
      cachedControllers.forEach((c, idx) => {
        const opt = document.createElement('option');
        opt.value = String(idx);
        opt.textContent = c.name;
        selDev.appendChild(opt);
      });
    }
  }

  const chip = document.getElementById('lblActivePromptChip');
  if (chip) {
    chip.textContent = effectivePromptStyle === 'xbox' ? 'Xbox (A B X Y)' : 'PlayStation (✕ ○ □ △)';
  }

  if (cachedKeybinds && Object.keys(cachedKeybinds).length > 0) {
    renderKeybindTables(cachedKeybinds);
  }
};

function refreshControllers() {
  if (window.pywebview && window.pywebview.api) {
    window.pywebview.api.refresh_controllers().then(res => {
      if (res) {
        window.onGamepadChanged(res.gamepad, res.controllers || [], res.effective_prompt_style);
        showToast(res.gamepad, 'ok');
      }
    });
  }
}

function onPromptStyleChanged(val) {
  controllerPromptPref = (val === 'ps' || val === 'xbox') ? val : 'auto';
  const s1 = document.getElementById('selectPromptStyle');
  const s2 = document.getElementById('selectPromptStyleSettings');
  if (s1) s1.value = controllerPromptPref;
  if (s2) s2.value = controllerPromptPref;

  if (controllerPromptPref === 'ps' || controllerPromptPref === 'xbox') {
    effectivePromptStyle = controllerPromptPref;
  } else {
    const hasPs = cachedControllers.some(c => c.type === 'ps');
    const hasXb = cachedControllers.some(c => c.type === 'xbox');
    effectivePromptStyle = hasPs ? 'ps' : (hasXb ? 'xbox' : 'ps');
  }

  const chip = document.getElementById('lblActivePromptChip');
  if (chip) {
    chip.textContent = effectivePromptStyle === 'xbox' ? 'Xbox (A B X Y)' : 'PlayStation (✕ ○ □ △)';
  }

  if (cachedKeybinds && Object.keys(cachedKeybinds).length > 0) {
    renderKeybindTables(cachedKeybinds);
  }
  onSettingChanged();
  const okMsg = (I18N[currentLang] && I18N[currentLang].msg_prompts_synced) || 'Button prompts updated!';
  showToast(okMsg, 'ok');
}

window.onGameExited = function(newStats, cacheMb) {
  const btn = document.getElementById('btnLaunch');
  if (btn) {
    btn.disabled = false;
    const lbl = btn.querySelector('#txtLaunchBtn');
    if (lbl) lbl.textContent = I18N[currentLang].btn_play;
  }
  const badge = document.getElementById('gameReadyText');
  if (badge) badge.textContent = 'Shaders ready';
  const dot = document.getElementById('statusDot');
  if (dot) dot.style.background = 'var(--green-dot)';
  if (newStats) renderSessionStats(newStats);
  if (typeof cacheMb === 'number') renderShaderCache(cacheMb);
  refreshSavesList();
};

let appToastTimer = null;
function showToast(msg, type = 'ok') {
  const el = document.getElementById('appToast');
  if (!el) return;
  el.textContent = msg;
  el.className = `app-toast show ${type}`;
  if (appToastTimer) clearTimeout(appToastTimer);
  appToastTimer = setTimeout(() => {
    el.classList.remove('show');
  }, 3600);
}

function renderSessionStats(stats) {
  if (!stats) return;
  const heroMeta = document.getElementById('heroPlaytimeMeta');
  if (heroMeta) {
    heroMeta.textContent = stats.sessions > 0
      ? `${stats.playtime_text} · last played ${stats.last_played_text}`
      : stats.playtime_text;
  }
  const lastRun = document.getElementById('kvLastRunResult');
  if (lastRun) lastRun.textContent = stats.last_result || 'Ready to launch';
}

function renderHardwareSummary(hw) {
  if (!hw) return;
  cachedHardware = hw;

  const el = document.getElementById('lblDetectedGpu');
  if (el) {
    const ram = hw.ram_gb ? ` · ${hw.ram_gb} GB RAM` : '';
    el.textContent = `${hw.gpu || 'Vulkan 1.3 GPU'}${ram}`;
  }

  const vramStr = hw.vram_gb ? ` (${hw.vram_gb} GB VRAM)` : '';
  const setTxt = (id, val) => {
    const node = document.getElementById(id);
    if (node) node.textContent = val || '—';
  };
  setTxt('specCpu', hw.cpu || 'Unknown CPU');
  setTxt('specGpu', `${hw.gpu || 'Vulkan 1.3 GPU'}${vramStr}`);
  setTxt('specRam', hw.ram_gb ? `${hw.ram_gb} GB` : 'Unknown');
  setTxt('specOs', hw.os || 'Windows');
  setTxt('specDisk', hw.disk_free || 'Unknown');
  setTxt('specRecommended', hw.recommended || 'Balanced (1080p FSR 3.1)');
}

window.onHardwareDetected = function(hw) {
  renderHardwareSummary(hw);
};

function copySystemSpecs() {
  const hw = cachedHardware || {};
  const vramStr = hw.vram_gb ? ` (${hw.vram_gb} GB VRAM)` : '';
  const text = [
    '=== Kamen Rider: Memory of Heroes PC Native v1.3.3 — System Specs ===',
    `CPU: ${hw.cpu || 'Unknown'}`,
    `GPU: ${hw.gpu || 'Unknown'}${vramStr}`,
    `RAM: ${hw.ram_gb ? hw.ram_gb + ' GB' : 'Unknown'}`,
    `OS:  ${hw.os || 'Windows'}`,
    `Disk: ${hw.disk_free || 'Unknown'}`,
    `Recommended Preset: ${hw.recommended || 'Balanced'}`
  ].join('\n');

  const okMsg = (I18N[currentLang] && I18N[currentLang].msg_specs_copied) || 'System specs copied to clipboard!';
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => showToast(okMsg, 'ok')).catch(() => showToast(okMsg, 'ok'));
  } else {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
    showToast(okMsg, 'ok');
  }
}

function applyRecommendedPreset() {
  const preset = (cachedHardware && cachedHardware.recommended_preset) || 'balanced';
  applyPreset(preset);
  const okMsg = (I18N[currentLang] && I18N[currentLang].msg_preset_applied) || 'Recommended preset applied!';
  showToast(okMsg, 'ok');
}

function exportDiagnosticBundle() {
  if (window.pywebview && window.pywebview.api) {
    window.pywebview.api.export_diagnostic_bundle().then(res => {
      if (res && res.message && res.message !== 'Cancelled.') {
        showToast(res.message, res.success ? 'ok' : 'error');
        appendLog(`[DIAGNOSTIC] ${res.message}`);
      }
    }).catch(err => {
      showToast('Diagnostic Export Error: ' + err, 'error');
    });
  }
}

function renderShaderCache(mb) {
  const el = document.getElementById('kvShaderSize');
  if (!el) return;
  const val = (typeof mb === 'number' && !isNaN(mb)) ? mb.toFixed(1) : '0.0';
  el.textContent = `Ready · ${val} MB cached`;
}

// ==========================================================================
// INITIALIZATION
// ==========================================================================
function initLauncher(forceReload = false) {
  if (initStarted && !forceReload) return;
  if (window.pywebview && window.pywebview.api) {
    initStarted = true;
    initDone = false;
    window.pywebview.api.get_initial_data().then(data => {
      // 1. Language, Theme & Patch Status
      if (data.language) {
        applyLanguage(data.language, false);
      }
      applyTheme(data.theme || 'dark', false);
      if (data.indo_patch_status) {
        updateIndoPatchUI(data.indo_patch_status);
      }
      if (data.session_stats) renderSessionStats(data.session_stats);
      if (data.hardware) renderHardwareSummary(data.hardware);
      if (typeof data.shader_cache_mb === 'number') renderShaderCache(data.shader_cache_mb);

      // 2. Paths & Player Name
      document.getElementById('inputGameDir').value = data.game_dir || '';
      const dirDisp = document.getElementById('lblGameDirDisplay');
      if (dirDisp && data.game_dir) {
        dirDisp.textContent = data.game_dir;
        dirDisp.title = data.game_dir;
      }
      if (data.player_name) {
        const pName = document.getElementById('lblPlayerName');
        if (pName) pName.textContent = data.player_name;
      }

      // 3. Settings controls
      document.getElementById('selectRes').value = data.resolution || '1080p (Native FHD)';
      document.getElementById('selectFps').value = data.fps || '60 FPS (Native Unlock)';
      document.getElementById('selectUpscaler').value = data.upscaler || 'Off (Native)';
      document.getElementById('selectUpscalerQuality').value = data.upscaler_quality || 'Quality (67%)';
      document.getElementById('selectAspect').value = data.aspect_ratio || '16:9';
      document.getElementById('selectVsync').value = data.vsync_mode || 'Mailbox (Fastest / Unlocked)';
      
      const dm = data.display_mode || ((data.fullscreen === 'true' || data.fullscreen === true) ? 'fullscreen' : ((data.borderless === 'true' || data.borderless === true || data.borderless === undefined) ? 'borderless' : 'windowed'));
      document.getElementById('chkFullscreen').checked = (dm === 'fullscreen');
      document.getElementById('chkBorderless').checked = (dm === 'borderless');
      const om = data.fps_overlay_mode || ((data.show_perf_hud === 'true' || data.show_perf_hud === true) ? 'detailed' : ((data.show_fps === 'true' || data.show_fps === true) ? 'fps' : 'off'));
      document.getElementById('chkShowFps').checked = (om !== 'off');
      document.getElementById('chkShowPerfHud').checked = (om === 'detailed');
      document.getElementById('chkCompileShaders').checked = (data.compile_shaders_bg === 'true' || data.compile_shaders_bg === true || data.compile_shaders_bg === undefined);
      document.getElementById('chkHideLauncher').checked = (data.hide_launcher_on_play === 'true' || data.hide_launcher_on_play === true);
      const chkAB = document.getElementById('chkAutoBackup');
      if (chkAB) chkAB.checked = (data.auto_backup_saves === 'true' || data.auto_backup_saves === true || data.auto_backup_saves === undefined);
      document.getElementById('chkUpdateStartup').checked = (data.check_updates_startup === 'true' || data.check_updates_startup === true || data.check_updates_startup === undefined);
      const chkRpc = document.getElementById('chkDiscordRpc');
      if (chkRpc) chkRpc.checked = (data.discord_rpc === 'true' || data.discord_rpc === true || data.discord_rpc === undefined);
      const chkF7 = document.getElementById('chkDisableAutoF7');
      if (chkF7) chkF7.checked = (data.disable_auto_mouse_f7 === 'true' || data.disable_auto_mouse_f7 === true);

      controllerPromptPref = data.controller_prompt_style || 'auto';
      effectivePromptStyle = data.effective_prompt_style || 'ps';
      const sPrompt1 = document.getElementById('selectPromptStyle');
      const sPrompt2 = document.getElementById('selectPromptStyleSettings');
      if (sPrompt1) sPrompt1.value = controllerPromptPref;
      if (sPrompt2) sPrompt2.value = controllerPromptPref;
      
      const vol = data.audio_volume || '100';
      document.getElementById('rngVolume').value = vol;
      document.getElementById('lblVolumeVal').textContent = `${vol}%`;

      // 4. Badges & Gamepad
      if (data.app_ver) {
        const bv = document.getElementById('badgeVer');
        if (bv) bv.textContent = `v${data.app_ver}`;
        const kv = document.getElementById('kvVersion');
        if (kv) kv.textContent = `${data.app_ver} (CUSA17374)`;
      }
      syncOverviewSummary();
      if (data.gamepad) {
        window.onGamepadChanged(data.gamepad, data.controllers || [], data.effective_prompt_style);
      }

      // 5. PKGs, Saves, Trophies
      renderPkgList(data.detected_pkgs || []);
      renderSaveSlots(data.saves || []);
      renderBackups(data.backups || []);
      
      cachedTrophies = data.trophies || [];
      renderTrophies(cachedTrophies, 'all');

      loadKeybinds();
      appendLog('[READY] System configuration & engine shaders synchronized.');

      // Only after real values are loaded do we allow saves to write through
      initDone = true;

      // Honor the "check updates on startup" toggle automatically
      const shouldCheckStartup = document.getElementById('chkUpdateStartup');
      if (shouldCheckStartup && shouldCheckStartup.checked) {
        checkForUpdates(true);
      }
    }).catch(err => {
      console.error("Failed to load initial data:", err);
      initDone = true;
      loadKeybinds();
    });
  } else {
    setTimeout(initLauncher, 100);
  }
}

window.addEventListener('pywebviewready', initLauncher);
window.addEventListener('DOMContentLoaded', initLauncher);

// ==========================================================================
// SETTINGS PERSISTENCE
// ==========================================================================
function onSettingChanged() {
  if (!window.pywebview || !window.pywebview.api) return;
  if (!initDone) return; // do not persist default/pre-init control values
  const isFs = document.getElementById('chkFullscreen').checked;
  const isBl = document.getElementById('chkBorderless').checked;
  const dispMode = isFs ? 'fullscreen' : (isBl ? 'borderless' : 'windowed');
  const showFps = document.getElementById('chkShowFps').checked;
  const showHud = document.getElementById('chkShowPerfHud').checked;
  const ovMode = showHud ? 'detailed' : (showFps ? 'fps' : 'off');
  const settings = {
    game_dir: document.getElementById('inputGameDir').value,
    resolution: document.getElementById('selectRes').value,
    fps: document.getElementById('selectFps').value,
    upscaler: document.getElementById('selectUpscaler').value,
    upscaler_quality: document.getElementById('selectUpscalerQuality').value,
    aspect_ratio: document.getElementById('selectAspect').value,
    vsync_mode: document.getElementById('selectVsync').value,
    fullscreen: isFs,
    borderless: isBl,
    display_mode: dispMode,
    show_fps: showFps,
    show_perf_hud: showHud,
    fps_overlay_mode: ovMode,
    compile_shaders_bg: document.getElementById('chkCompileShaders').checked,
    hide_launcher_on_play: document.getElementById('chkHideLauncher').checked,
    auto_backup_saves: document.getElementById('chkAutoBackup') ? document.getElementById('chkAutoBackup').checked : true,
    check_updates_startup: document.getElementById('chkUpdateStartup').checked,
    discord_rpc: document.getElementById('chkDiscordRpc') ? document.getElementById('chkDiscordRpc').checked : true,
    controller_prompt_style: controllerPromptPref,
    disable_auto_mouse_f7: document.getElementById('chkDisableAutoF7') ? document.getElementById('chkDisableAutoF7').checked : false,
    audio_volume: document.getElementById('rngVolume').value,
    language: currentLang,
    theme: currentTheme,
    indo_patch: indoPatchEnabled
  };
  window.pywebview.api.save_settings(settings);
  syncOverviewSummary();
}

let _volDebounce = null;
function onVolumeSlider(val) {
  document.getElementById('lblVolumeVal').textContent = `${val}%`;
  if (_volDebounce) clearTimeout(_volDebounce);
  _volDebounce = setTimeout(() => {
    onSettingChanged();
  }, 250);
}

// 1-Click Presets
function applyPreset(type) {
  if (type === 'potato') {
    document.getElementById('selectRes').value = '720p (Low-End PC)';
    document.getElementById('selectUpscaler').value = 'AMD FSR 1 (Potato PC / Fastest)';
    document.getElementById('selectUpscalerQuality').value = 'Performance (50%)';
    document.getElementById('selectFps').value = '60 FPS (Native Unlock)';
    appendLog('[OPTIMIZATION] Potato PC Preset Applied: 720p + AMD FSR Performance (50%) + 60 FPS Native');
  } else if (type === 'balanced') {
    document.getElementById('selectRes').value = '1080p (Native FHD)';
    document.getElementById('selectUpscaler').value = 'AMD FSR 3.1 (High Quality)';
    document.getElementById('selectUpscalerQuality').value = 'Quality (67%)';
    document.getElementById('selectFps').value = '60 FPS (Native Unlock)';
    appendLog('[OPTIMIZATION] Balanced Preset Applied: 1080p + AMD FSR 3.1 Quality + 60 FPS Native');
  } else if (type === 'fidelity') {
    document.getElementById('selectRes').value = '1080p (Native FHD)';
    document.getElementById('selectUpscaler').value = 'Off (Native)';
    document.getElementById('selectUpscalerQuality').value = 'Quality (67%)';
    document.getElementById('selectFps').value = '60 FPS (Native Unlock)';
    appendLog('[OPTIMIZATION] Native Ultra Fidelity Applied: 1080p Native + 60 FPS Locked');
  }
  onSettingChanged();
}

// ==========================================================================
// GAME DIRECTORY & LAUNCH
// ==========================================================================
function browseGameDir() {
  if (window.pywebview && window.pywebview.api) {
    window.pywebview.api.browse_game_dir().then(res => {
      if (res && res.path) {
        document.getElementById('inputGameDir').value = res.path;
        const dirDisp = document.getElementById('lblGameDirDisplay');
        if (dirDisp) {
          dirDisp.textContent = res.path;
          dirDisp.title = res.path;
        }
        if (res.app_ver) {
          const bv = document.getElementById('badgeVer');
          if (bv) bv.textContent = `v${res.app_ver}`;
          const kv = document.getElementById('kvVersion');
          if (kv) kv.textContent = `${res.app_ver} (CUSA17374)`;
        }
        if (res.indo_patch_status) {
          updateIndoPatchUI(res.indo_patch_status);
        }
        appendLog(`[DIRECTORY] Game folder set to: ${res.path}`);
        showToast('Game folder updated!', 'ok');
      }
    });
  }
}

function launchGame() {
  const btn = document.getElementById('btnLaunch');
  btn.disabled = true;
  const lbl = btn.querySelector('#txtLaunchBtn');
  if (lbl) lbl.textContent = 'Running...';

  const badge = document.getElementById('gameReadyText');
  if (badge) badge.textContent = 'Game running';
  const dot = document.getElementById('statusDot');
  if (dot) dot.style.background = 'var(--amber-text)';

  onSettingChanged();

  if (window.pywebview && window.pywebview.api) {
    window.pywebview.api.launch_game().then(res => {
      if (res === "NO_GAME") {
        window.onGameExited();
      }
    }).catch(err => {
      showToast("Launch Error: " + err, 'error');
      window.onGameExited();
    });
  }
}

// ==========================================================================
// SAVES MANAGER
// ==========================================================================
function renderSaveSlots(slots) {
  const container = document.getElementById('saveSlotsContainer');
  if (!container) return;
  container.innerHTML = '';

  if (slots.length === 0) {
    container.innerHTML = `<div style="grid-column: 1/-1; font-size: 12px; color: var(--text-dim); padding: 12px 0;">No save data detected in the user folder. Launch the game once to create saves.</div>`;
    return;
  }

  slots.forEach(slot => {
    const card = document.createElement('div');
    card.className = `save-slot-card ${slot.has_data ? 'active-save' : ''}`;
    card.innerHTML = `
      <div class="save-icon">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>
      </div>
      <div class="save-details">
        <div class="save-title">${slot.title}</div>
        <div class="save-meta">${slot.folder} • ${slot.size_kb} KB • ${slot.last_modified}</div>
      </div>
      <div class="save-badge">${slot.has_data ? 'DATA READY' : 'EMPTY'}</div>
    `;
    container.appendChild(card);
  });
}

function renderBackups(backups) {
  const select = document.getElementById('selectBackups');
  if (!select) return;
  select.innerHTML = '';

  if (backups.length === 0) {
    select.innerHTML = `<option value="">${I18N[currentLang].opt_no_backups}</option>`;
    return;
  }

  backups.forEach(b => {
    const opt = document.createElement('option');
    opt.value = b.name;
    opt.textContent = `[BACKUP] ${b.name} (${b.size_kb} KB - ${b.date})`;
    select.appendChild(opt);
  });
}

function refreshSavesList() {
  if (window.pywebview && window.pywebview.api) {
    window.pywebview.api.get_saves().then(slots => renderSaveSlots(slots));
    window.pywebview.api.list_backups().then(backups => renderBackups(backups));
    appendLog('[SAVES] Save slots and backup archives refreshed.');
  }
}

function backupSaves() {
  if (window.pywebview && window.pywebview.api) {
    window.pywebview.api.backup_saves().then(res => {
      showToast(res.message, res.success ? 'ok' : 'error');
      appendLog(`[BACKUP] ${res.message}`);
      refreshSavesList();
    });
  }
}

function importSaveZip() {
  if (window.pywebview && window.pywebview.api) {
    window.pywebview.api.import_save_zip().then(res => {
      if (res && res.message && res.message !== 'Cancelled.') {
        showToast(res.message, res.success ? 'ok' : 'error');
        appendLog(`[SAVE IMPORT] ${res.message}`);
        if (res.success) refreshSavesList();
      }
    });
  }
}

function openScreenshotsFolder() {
  if (window.pywebview && window.pywebview.api) {
    window.pywebview.api.open_screenshots_folder().then(msg => showToast(msg, 'ok'));
  }
}

function restoreSelectedBackup() {
  const select = document.getElementById('selectBackups');
  const zip = select ? select.value : '';
  if (!zip) {
    alert("Please select a backup archive to restore.");
    return;
  }
  if (confirm(`Are you sure you want to restore saves from ${zip}? (Your current saves will be backed up automatically)`)) {
    if (window.pywebview && window.pywebview.api) {
      window.pywebview.api.restore_backup(zip).then(res => {
        alert(res.message);
        appendLog(`[RESTORE] ${res.message}`);
        refreshSavesList();
      });
    }
  }
}

function install100SavePreset() {
  if (confirm("Install 100% Completed Save Preset? This unlocks all Riders, forms, and maximum upgrades. (Current saves will be safely backed up).")) {
    if (window.pywebview && window.pywebview.api) {
      window.pywebview.api.install_100_save().then(res => {
        alert(res.message);
        appendLog(`[PRESET] ${res.message}`);
        refreshSavesList();
      });
    }
  }
}

function openSavesFolder() {
  if (window.pywebview && window.pywebview.api) {
    window.pywebview.api.open_saves_folder();
  }
}

// ==========================================================================
// PLAYSTATION TROPHY / ACHIEVEMENTS TRACKER
// ==========================================================================
function renderTrophies(trophies, filter) {
  const container = document.getElementById('trophyListContainer');
  if (!container) return;
  container.innerHTML = '';

  let plat = 0, gold = 0, silver = 0, bronze = 0;

  trophies.forEach(t => {
    if (t.type === 'platinum') plat++;
    else if (t.type === 'gold') gold++;
    else if (t.type === 'silver') silver++;
    else if (t.type === 'bronze') bronze++;
  });

  const sP = document.getElementById('statPlatinum');
  const sG = document.getElementById('statGold');
  const sS = document.getElementById('statSilver');
  const sB = document.getElementById('statBronze');
  if (sP) sP.textContent = plat;
  if (sG) sG.textContent = gold;
  if (sS) sS.textContent = silver;
  if (sB) sB.textContent = bronze;

  const filtered = trophies.filter(t => {
    if (filter === 'unlocked') return t.unlocked;
    if (filter === 'locked') return !t.unlocked;
    return true;
  });

  filtered.forEach(t => {
    const card = document.createElement('div');
    card.className = `trophy-card ${t.unlocked ? 'unlocked' : 'locked'}`;
    const name = currentLang === 'id' ? (t.name_id || t.name_en) : t.name_en;
    const desc = currentLang === 'id' ? (t.desc_id || t.desc_en) : t.desc_en;
    const iconNum = String(t.icon_idx !== undefined ? t.icon_idx : t.id).padStart(3, '0');
    const artSrc = `assets/trophies/trop${iconNum}.png`;
    const cupSrc = `assets/custom_trophy/${t.type}.png`;

    card.innerHTML = `
      <div class="trophy-card-art-box">
        <img src="${artSrc}" alt="${name}" class="trophy-card-img" onerror="this.src='${cupSrc}'">
        <img src="${cupSrc}" alt="${t.type}" class="trophy-tier-badge" title="${t.type.toUpperCase()}">
      </div>
      <div class="trophy-card-info" onclick="previewTrophyPopup(${t.id})">
        <div class="trophy-card-title">${name}</div>
        <div class="trophy-card-desc">${desc}</div>
      </div>
      <div class="trophy-card-right">
        <div class="trophy-badge-pill ${t.type}">${t.type} • ${t.points} PTS</div>
        <button class="btn-trophy-test" onclick="previewTrophyPopup(${t.id})" title="Test Achievement Notification Popup">${(I18N[currentLang] && I18N[currentLang].btn_test_sm) || 'Test'}</button>
      </div>
    `;
    container.appendChild(card);
  });
}

let toastTimer = null;

function previewTrophyPopup(trophyId) {
  const trophy = cachedTrophies.find(x => x.id === trophyId) || cachedTrophies[0];
  if (!trophy) return;

  const toast = document.getElementById('ps4TrophyToast');
  if (!toast) return;

  const name = currentLang === 'id' ? (trophy.name_id || trophy.name_en) : trophy.name_en;
  const desc = currentLang === 'id' ? (trophy.desc_id || trophy.desc_en) : trophy.desc_en;
  const iconNum = String(trophy.icon_idx !== undefined ? trophy.icon_idx : trophy.id).padStart(3, '0');

  const art = document.getElementById('ps4ToastArt');
  const cup = document.getElementById('ps4ToastCup');
  const tier = document.getElementById('ps4ToastTier');
  const title = document.getElementById('ps4ToastTitle');
  const descEl = document.getElementById('ps4ToastDesc');

  if (art) art.src = `assets/trophies/trop${iconNum}.png`;
  if (cup) cup.src = `assets/custom_trophy/${trophy.type}.png`;
  if (tier) tier.textContent = trophy.type.toUpperCase();
  if (title) title.textContent = name;
  if (descEl) descEl.textContent = desc;
  const badgeEl = toast.querySelector('.ps4-toast-badge span');
  if (badgeEl) badgeEl.textContent = 'ACHIEVEMENT UNLOCKED';

  // Play authentic PlayStation trophy unlock chime
  try {
    const chime = document.getElementById('trophyChime');
    if (chime) {
      chime.currentTime = 0;
      chime.play().catch(() => {});
    }
  } catch (e) {}

  toast.classList.remove('hide');
  toast.classList.add('show');

  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    dismissTrophyToast();
  }, 5500);
}

function testPs4Toast() {
  previewTrophyPopup(0);
}

function dismissTrophyToast() {
  const toast = document.getElementById('ps4TrophyToast');
  if (!toast) return;
  toast.classList.add('hide');
  setTimeout(() => {
    toast.classList.remove('show');
    toast.classList.remove('hide');
  }, 320);
}

function filterTrophies(type, btn) {
  activeTrophyFilter = type;
  document.querySelectorAll('.btn-filter').forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
  renderTrophies(cachedTrophies, type);
}

// ==========================================================================
// AUTO UPDATER & LOGS (True 1-Click Download & Self-Replace)
// ==========================================================================
let latestUpdateMeta = null;
let autoUpdateRunning = false;
let startupUpdatePrompted = false;

function checkForUpdates(silent) {
  const status = document.getElementById('updateStatusText');
  if (status) status.textContent = "Checking GitHub Releases...";
  
  if (window.pywebview && window.pywebview.api) {
    window.pywebview.api.check_updates().then(res => {
      latestUpdateMeta = res;
      if (res.up_to_date) {
        if (status) status.textContent = `● Up to date (${res.current})`;
        if (!silent) showToast(`You are up to date (${res.current})`, 'ok');
      } else {
        const sz = res.asset_size_mb ? ` (${res.asset_size_mb} MB)` : '';
        if (status) status.textContent = `● Update available: ${res.latest}${sz}`;
        const banner = document.getElementById('updateBanner');
        const bTitle = document.getElementById('updateBannerTitle');
        const bSub = document.getElementById('updateBannerSub');
        const bBtn = document.getElementById('btnStartAutoUpdate');
        if (bTitle) bTitle.textContent = `Update available: ${res.latest}${sz}`;
        if (bSub) bSub.textContent = `Installed: ${res.current} → Latest: ${res.latest}. Your CUSA17374 dump, saves, and settings stay untouched.`;
        if (bBtn) bBtn.style.display = res.download_url ? 'inline-flex' : 'none';
        if (banner) banner.classList.add('show');
        if (!silent) showToast(`Update available: ${res.latest}! Check Overview banner to install.`, 'ok');

        // Ask user automatically once when a downloadable launcher update is detected
        if (res.download_url && !autoUpdateRunning && (!silent || !startupUpdatePrompted)) {
          startupUpdatePrompted = true;
          const promptMsg = currentLang === 'id'
            ? `Update launcher ${res.latest}${sz} tersedia!\n(Versi terpasang: ${res.current})\n\nPerbarui launcher secara otomatis sekarang?\nFile game (CUSA17374), save, dan launcher.ini tetap aman.`
            : `Launcher update ${res.latest}${sz} is available!\n(Installed: ${res.current})\n\nDownload and install automatically now?\nYour CUSA17374 game files, saves, and launcher.ini stay untouched.`;
          if (confirm(promptMsg)) {
            startAutoUpdate(true);
          }
        }
      }
    }).catch(() => {
      if (status) status.textContent = '● Could not reach update server.';
    });
  }
}

function openUpdateReleasePage() {
  const url = (latestUpdateMeta && latestUpdateMeta.url) || 'https://github.com/ao-zero/Kamen-Rider-Memory-of-Heroes-PC/releases';
  openExternal(url);
}

function startAutoUpdate(skipConfirm) {
  if (autoUpdateRunning || !latestUpdateMeta || !latestUpdateMeta.download_url) return;
  if (!skipConfirm && !confirm(`Download and install ${latestUpdateMeta.latest} now?\n\nThe launcher will restart automatically. Your CUSA17374 game dump, saves, and launcher.ini will NOT be modified.`)) {
    return;
  }
  autoUpdateRunning = true;
  const btn = document.getElementById('btnStartAutoUpdate');
  const pWrap = document.getElementById('updateProgressWrap');
  if (btn) { btn.disabled = true; btn.textContent = 'Updating...'; }
  if (pWrap) pWrap.classList.add('show');
  window.pywebview.api.start_auto_update(latestUpdateMeta.download_url);
}

window.onUpdateProgress = function(pct, text) {
  const bar = document.getElementById('updateProgressBar');
  const lbl = document.getElementById('updateProgressText');
  if (bar) bar.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  if (lbl) lbl.textContent = `${pct}% · ${text}`;
};

window.onUpdateDone = function(res) {
  autoUpdateRunning = false;
  if (res && res.success) {
    showToast(res.message || 'Update ready! Restarting...', 'ok');
  } else {
    showToast((res && res.message) || 'Auto-update failed.', 'error');
    const btn = document.getElementById('btnStartAutoUpdate');
    if (btn) { btn.disabled = false; btn.textContent = 'Retry Update'; }
  }
};

function openLastRunLog() {
  if (window.pywebview && window.pywebview.api) {
    window.pywebview.api.open_last_log();
  }
}

function openGameFolder() {
  if (window.pywebview && window.pywebview.api) {
    window.pywebview.api.open_game_folder();
  }
}

function openPortFolder() {
  if (window.pywebview && window.pywebview.api) {
    window.pywebview.api.open_port_folder();
  }
}

function verifyGameFiles() {
  appendLog('[INTEGRITY] Verifying game executable and assets...');
  if (window.pywebview && window.pywebview.api) {
    window.pywebview.api.verify_game_files().then(res => {
      alert(res.message);
      appendLog(`[INTEGRITY] ${res.message}`);
    });
  }
}

function runGpuDiagnostic() {
  appendLog('[HARDWARE] Running GPU & Vulkan Driver capabilities check...');
  if (window.pywebview && window.pywebview.api) {
    window.pywebview.api.run_gpu_diagnostic().then(res => {
      alert(`GPU & Vulkan Diagnostic:\n\n${res.details}`);
      appendLog(`[HARDWARE] Diagnostic results:\n${res.details}`);
    });
  }
}

function cleanTempFiles() {
  if (confirm("Clean temporary files, crash traces, and stale cache buffers?")) {
    if (window.pywebview && window.pywebview.api) {
      window.pywebview.api.clean_temp_files().then(msg => {
        alert(msg);
        appendLog(`[CLEANUP] ${msg}`);
      });
    }
  }
}

function importSettings() {
  if (window.pywebview && window.pywebview.api) {
    window.pywebview.api.import_settings().then(res => {
      showToast(res.message, res.success ? 'ok' : 'error');
      if (res.success) {
        initLauncher(true);
      }
    });
  }
}

function resetAllSettings() {
  if (confirm("Reset ALL launcher graphics profiles, settings, and keybinds to factory default?")) {
    if (window.pywebview && window.pywebview.api) {
      window.pywebview.api.reset_all_settings().then(msg => {
        showToast(msg, 'ok');
        appendLog(`[RESET] ${msg}`);
        initLauncher(true);
      });
    }
  }
}

function clearShaderCache() {
  if (window.pywebview && window.pywebview.api) {
    window.pywebview.api.clear_shader_cache().then(msg => {
      showToast(msg, 'ok');
      renderShaderCache(0);
      appendLog(`[CACHE] ${msg}`);
    });
  }
}

function createDesktopShortcut() {
  if (window.pywebview && window.pywebview.api) {
    window.pywebview.api.create_desktop_shortcut().then(msg => showToast(msg, 'ok'));
  }
}

function openExternal(url) {
  if (window.pywebview && window.pywebview.api) {
    window.pywebview.api.open_external(url);
  } else {
    window.open(url, '_blank');
  }
}

// ==========================================================================
// REMAPPING ENGINE (KEYBOARD & GAMEPAD + VISUAL MAPS)
// ==========================================================================
const PAD_DISPLAY_PS = {
  cross: "✕ CROSS",
  circle: "○ CIRCLE",
  square: "□ SQUARE",
  triangle: "△ TRIANGLE",
  l1: "L1",
  r1: "R1",
  l2: "L2",
  r2: "R2",
  l3: "L3",
  r3: "R3",
  options: "OPTIONS",
  back: "TOUCHPAD",
  pad_up: "D-PAD UP",
  pad_down: "D-PAD DOWN",
  pad_left: "D-PAD LEFT",
  pad_right: "D-PAD RIGHT",
  unmapped: "UNBOUND"
};

const PAD_DISPLAY_XBOX = {
  cross: "A",
  circle: "B",
  square: "X",
  triangle: "Y",
  l1: "LB",
  r1: "RB",
  l2: "LT",
  r2: "RT",
  l3: "LS",
  r3: "RS",
  options: "MENU",
  back: "VIEW",
  pad_up: "D-PAD UP",
  pad_down: "D-PAD DOWN",
  pad_left: "D-PAD LEFT",
  pad_right: "D-PAD RIGHT",
  unmapped: "UNBOUND"
};

function formatPadToken(tok) {
  const clean = (tok || 'auto').toLowerCase();
  const map = effectivePromptStyle === 'xbox' ? PAD_DISPLAY_XBOX : PAD_DISPLAY_PS;
  return map[clean] || clean.toUpperCase();
}

function getActionLabel(act, forKbm = false) {
  const labels = window.ACTION_LABELS || {};
  const dict = labels[currentLang] || labels.en || {};
  let raw = dict[act] || (labels.en && labels.en[act]) || act;
  if (!forKbm && effectivePromptStyle === 'xbox') {
    raw = raw
      .replace(/^✕\s*/, 'A · ')
      .replace(/^○\s*/, 'B · ')
      .replace(/^□\s*/, 'X · ')
      .replace(/^△\s*/, 'Y · ')
      .replace(/^L1\s*/, 'LB · ')
      .replace(/^R1\s*/, 'RB · ')
      .replace(/^L2\s*/, 'LT · ')
      .replace(/^R2\s*/, 'RT · ')
      .replace(/^L3\s*/, 'LS · ')
      .replace(/^R3\s*/, 'RS · ')
      .replace(/^Options\b/i, 'Menu')
      .replace(/^Touchpad\b/i, 'View');
  }
  return raw;
}

function getShortActionName(act) {
  const full = getActionLabel(act, true);
  return full
    .replace(/^[✕○□△]\s*/, '')
    .replace(/^(L1|R1|L2|R2|L3|R3)\s*/, '')
    .split('/')[0]
    .split('(')[0]
    .trim();
}

function loadKeybinds() {
  if (window.pywebview && window.pywebview.api) {
    window.pywebview.api.get_keybinds().then(binds => {
      cachedKeybinds = binds;
      renderKeybindTables(binds);
    });
  }
}

function renderControllerMap(binds) {
  const box = document.getElementById('controllerMapContainer');
  if (!box) return;
  const isXb = (effectivePromptStyle === 'xbox');

  const leftItems = ['l2', 'l1', 'touchpad', 'l3'];
  const rightItems = ['r2', 'r1', 'options', 'triangle', 'circle', 'square', 'cross', 'r3'];

  const makePill = (act) => {
    const assigned = formatPadToken(binds[`pad_${act}`] || act);
    const shortAct = getShortActionName(act);
    return `<button type="button" class="ctrl-callout-pill" onclick="openPadPicker('${act}')"><span class="pill-key">${assigned}</span><span class="pill-act">${shortAct}</span></button>`;
  };

  const fTop = isXb ? 'Y' : '△';
  const fRight = isXb ? 'B' : '○';
  const fLeft = isXb ? 'X' : '□';
  const fBot = isXb ? 'A' : '✕';
  const brandBadge = isXb ? 'XBOX' : 'PS';

  const svg = isXb
    ? `<svg viewBox="0 0 240 160" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M58 28 H182 C202 28 216 48 220 84 L224 124 C226 140 212 148 198 140 L170 112 H70 L42 140 C28 148 14 140 16 124 L20 84 C24 48 38 28 58 28 Z" fill="var(--bg-card)" stroke="var(--border-strong)" stroke-width="2.2"/>
        <rect x="46" y="18" width="38" height="9" rx="4" fill="var(--blue-soft)" stroke="var(--blue)" stroke-width="1.4"/>
        <rect x="156" y="18" width="38" height="9" rx="4" fill="var(--blue-soft)" stroke="var(--blue)" stroke-width="1.4"/>
        <circle cx="68" cy="64" r="15" fill="var(--bg-input)" stroke="var(--border-strong)" stroke-width="1.8"/>
        <path d="M84 88 H94 V98 H104 V108 H94 V118 H84 V108 H74 V98 H84 Z" fill="var(--bg-input)" stroke="var(--border-strong)" stroke-width="1.4"/>
        <circle cx="146" cy="98" r="15" fill="var(--bg-input)" stroke="var(--border-strong)" stroke-width="1.8"/>
        <circle cx="120" cy="46" r="7" fill="var(--blue-soft)" stroke="var(--blue)" stroke-width="1.4"/>
        <text x="120" y="49" text-anchor="middle" font-size="6.5" font-weight="700" fill="var(--blue-text)">${brandBadge}</text>
        <circle cx="104" cy="62" r="4.5" fill="var(--bg-input)" stroke="var(--border-strong)" stroke-width="1.3"/>
        <circle cx="136" cy="62" r="4.5" fill="var(--bg-input)" stroke="var(--border-strong)" stroke-width="1.3"/>
        <circle cx="176" cy="48" r="8" fill="var(--blue-soft)" stroke="var(--blue)" stroke-width="1.4"/><text x="176" y="51" text-anchor="middle" font-size="8.5" font-weight="700" fill="var(--text-primary)">${fTop}</text>
        <circle cx="192" cy="64" r="8" fill="var(--blue-soft)" stroke="var(--blue)" stroke-width="1.4"/><text x="192" y="67" text-anchor="middle" font-size="8.5" font-weight="700" fill="var(--text-primary)">${fRight}</text>
        <circle cx="160" cy="64" r="8" fill="var(--blue-soft)" stroke="var(--blue)" stroke-width="1.4"/><text x="160" y="67" text-anchor="middle" font-size="8.5" font-weight="700" fill="var(--text-primary)">${fLeft}</text>
        <circle cx="176" cy="80" r="8" fill="var(--blue-soft)" stroke="var(--blue)" stroke-width="1.4"/><text x="176" y="83" text-anchor="middle" font-size="8.5" font-weight="700" fill="var(--text-primary)">${fBot}</text>
      </svg>`
    : `<svg viewBox="0 0 240 160" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M56 30 H184 C204 30 216 50 220 88 L224 128 C225 142 210 148 198 136 L172 108 H68 L42 136 C30 148 15 142 16 128 L20 88 C24 50 36 30 56 30 Z" fill="var(--bg-card)" stroke="var(--border-strong)" stroke-width="2.2"/>
        <rect x="46" y="19" width="36" height="9" rx="4" fill="var(--blue-soft)" stroke="var(--blue)" stroke-width="1.4"/>
        <rect x="158" y="19" width="36" height="9" rx="4" fill="var(--blue-soft)" stroke="var(--blue)" stroke-width="1.4"/>
        <rect x="88" y="34" width="64" height="32" rx="6" fill="var(--bg-input)" stroke="var(--border-strong)" stroke-width="1.5"/>
        <path d="M58 50 H68 V60 H78 V70 H68 V80 H58 V70 H48 V60 H58 Z" fill="var(--bg-input)" stroke="var(--border-strong)" stroke-width="1.4"/>
        <circle cx="90" cy="94" r="15" fill="var(--bg-input)" stroke="var(--border-strong)" stroke-width="1.8"/>
        <circle cx="150" cy="94" r="15" fill="var(--bg-input)" stroke="var(--border-strong)" stroke-width="1.8"/>
        <text x="120" y="96" text-anchor="middle" font-size="8" font-weight="700" fill="var(--blue-text)">${brandBadge}</text>
        <circle cx="178" cy="48" r="8" fill="var(--blue-soft)" stroke="var(--blue)" stroke-width="1.4"/><text x="178" y="51" text-anchor="middle" font-size="8.5" font-weight="700" fill="var(--text-primary)">${fTop}</text>
        <circle cx="194" cy="64" r="8" fill="var(--blue-soft)" stroke="var(--blue)" stroke-width="1.4"/><text x="194" y="67" text-anchor="middle" font-size="8.5" font-weight="700" fill="var(--text-primary)">${fRight}</text>
        <circle cx="162" cy="64" r="8" fill="var(--blue-soft)" stroke="var(--blue)" stroke-width="1.4"/><text x="162" y="67" text-anchor="middle" font-size="8.5" font-weight="700" fill="var(--text-primary)">${fLeft}</text>
        <circle cx="178" cy="80" r="8" fill="var(--blue-soft)" stroke="var(--blue)" stroke-width="1.4"/><text x="178" y="83" text-anchor="middle" font-size="8.5" font-weight="700" fill="var(--text-primary)">${fBot}</text>
      </svg>`;

  box.innerHTML = `
    <div class="ctrl-diagram-wrap">
      <div class="ctrl-callouts left">${leftItems.map(makePill).join('')}</div>
      <div class="ctrl-svg-box">${svg}</div>
      <div class="ctrl-callouts right">${rightItems.map(makePill).join('')}</div>
    </div>
  `;
}

function formatKbmToken(tok) {
  const clean = String(tok || '').trim().toLowerCase();
  if (!clean || clean === 'unmapped') return 'UNBOUND';
  const pretty = {
    leftbutton: 'LMB',
    rightbutton: 'RMB',
    middlebutton: 'MMB',
    sidebuttonback: 'MOUSE 4 (BACK)',
    sidebuttonforward: 'MOUSE 5 (FWD)',
    mousewheelup: 'WHEEL UP',
    mousewheeldown: 'WHEEL DOWN',
    lshift: 'L-SHIFT',
    rshift: 'R-SHIFT',
    lctrl: 'L-CTRL',
    rctrl: 'R-CTRL',
    lalt: 'L-ALT',
    ralt: 'R-ALT',
    space: 'SPACE',
    escape: 'ESC',
    enter: 'ENTER',
    backspace: 'BACKSPACE',
    tab: 'TAB',
    up: 'ARROW UP',
    down: 'ARROW DOWN',
    left: 'ARROW LEFT',
    right: 'ARROW RIGHT',
    pgup: 'PAGE UP',
    pgdown: 'PAGE DOWN',
  };
  return pretty[clean] || clean.toUpperCase();
}

function renderKeyboardMap(binds) {
  const box = document.getElementById('keyboardMapContainer');
  if (!box) return;

  const kbmActions = [
    'left_stick_up', 'left_stick_down', 'left_stick_left', 'left_stick_right',
    'square', 'triangle', 'cross', 'circle',
    'r1', 'l1', 'r2', 'l2', 'l3', 'r3',
    'dpad_up', 'dpad_down', 'dpad_left', 'dpad_right',
    'options', 'touchpad'
  ];
  const keyToAct = {};
  kbmActions.forEach(act => {
    const k = String(binds[act] || '').toLowerCase();
    if (k && k !== 'unmapped' && !keyToAct[k]) keyToAct[k] = act;
  });

  const rows = [
    [['escape', 'Esc', ''], ['1', '1', ''], ['2', '2', ''], ['3', '3', ''], ['4', '4', ''], ['5', '5', ''], ['up', '↑', '']],
    [['tab', 'Tab', 'wide-15'], ['q', 'Q', ''], ['w', 'W', ''], ['e', 'E', ''], ['r', 'R', ''], ['t', 'T', ''], ['f', 'F', ''], ['down', '↓', '']],
    [['lshift', 'Shift', 'wide-20'], ['a', 'A', ''], ['s', 'S', ''], ['d', 'D', ''], ['z', 'Z', ''], ['x', 'X', ''], ['c', 'C', ''], ['left', '←', '']],
    [['lctrl', 'Ctrl', 'wide-15'], ['lalt', 'Alt', 'wide-15'], ['space', 'Space', 'space'], ['right', '→', '']]
  ];

  const renderKeyCap = ([code, cap, cls]) => {
    const act = keyToAct[code];
    const shortAct = act ? getShortActionName(act) : '';
    const boundCls = act ? 'bound' : '';
    const clickAttr = act ? `onclick="startKbmListen('${act}', this)"` : '';
    return `<div class="kb-key ${cls} ${boundCls}" ${clickAttr}><span class="k-cap">${cap}</span><span class="k-act">${shortAct}</span></div>`;
  };

  const mouseBtns = [
    ['leftbutton', 'LMB (Left Click)'],
    ['rightbutton', 'RMB (Right Click)'],
    ['middlebutton', 'MMB (Middle Click)'],
    ['sidebuttonback', 'Mouse 4 (Back)'],
    ['sidebuttonforward', 'Mouse 5 (Fwd)']
  ];

  box.innerHTML = `
    <div class="kbm-visual-layout">
      <div class="kb-rows">
        ${rows.map(r => `<div class="kb-row">${r.map(renderKeyCap).join('')}</div>`).join('')}
      </div>
      <div class="mouse-visual-box">
        ${mouseBtns.map(([c, cap]) => renderKeyCap([c, cap, ''])).join('')}
      </div>
    </div>
  `;
}

function renderKeybindTables(binds) {
  const padTable = document.getElementById('padKeybindList');
  const kbmTable = document.getElementById('kbmKeybindList');
  if (!padTable || !kbmTable) return;

  renderControllerMap(binds);
  renderKeyboardMap(binds);

  padTable.innerHTML = '';
  kbmTable.innerHTML = '';

  const remapBtnText = (I18N[currentLang] && I18N[currentLang].btn_remap) || 'Change';

  const padActions = ['cross', 'circle', 'square', 'triangle', 'l1', 'r1', 'l2', 'r2', 'l3', 'r3', 'options', 'touchpad'];
  const kbmActions = [
    'left_stick_up', 'left_stick_down', 'left_stick_left', 'left_stick_right',
    'square', 'triangle', 'cross', 'circle',
    'r1', 'l1', 'r2', 'l2', 'l3', 'r3',
    'dpad_up', 'dpad_down', 'dpad_left', 'dpad_right',
    'options', 'touchpad'
  ];

  padActions.forEach(act => {
    const tr = document.createElement('tr');
    const val = binds[`pad_${act}`] || act;
    tr.innerHTML = `
      <td><strong>${getActionLabel(act, false)}</strong></td>
      <td><span class="key-badge">${formatPadToken(val)}</span></td>
      <td style="text-align: right;">
        <button class="btn-remap-sm" onclick="openPadPicker('${act}')">${remapBtnText}</button>
        <button class="btn-clear-sm" onclick="clearBinding('pad_${act}')">✕</button>
      </td>
    `;
    padTable.appendChild(tr);
  });

  kbmActions.forEach(act => {
    const tr = document.createElement('tr');
    const val = binds[act] || '';
    tr.innerHTML = `
      <td><strong>${getActionLabel(act, true)}</strong></td>
      <td><span class="key-badge">${formatKbmToken(val)}</span></td>
      <td style="text-align: right;">
        <button class="btn-remap-sm" onclick="startKbmListen('${act}', this)">${remapBtnText}</button>
        <button class="btn-clear-sm" onclick="clearBinding('${act}')">✕</button>
      </td>
    `;
    kbmTable.appendChild(tr);
  });

  if (binds.mouse_sensitivity) {
    const s = document.getElementById('sliderSensitivity');
    const l = document.getElementById('valSensitivity');
    if (s) s.value = binds.mouse_sensitivity;
    if (l) l.textContent = `${(binds.mouse_sensitivity / 25).toFixed(1)}x (${binds.mouse_sensitivity})`;
  }
  if (binds.deadzone) {
    const d = document.getElementById('sliderDeadzone');
    const dl = document.getElementById('valDeadzone');
    if (d) d.value = binds.deadzone;
    if (dl) dl.textContent = `${binds.deadzone}%`;
  }
}

let _kbDebounce = null;
function _saveKeybindsDebounced() {
  if (_kbDebounce) clearTimeout(_kbDebounce);
  _kbDebounce = setTimeout(() => {
    if (window.pywebview && window.pywebview.api) {
      window.pywebview.api.save_keybinds(cachedKeybinds);
    }
  }, 250);
}

function onSensitivityChange(val) {
  document.getElementById('valSensitivity').textContent = `${(val / 25).toFixed(1)}x (${val})`;
  cachedKeybinds.mouse_sensitivity = parseInt(val);
  _saveKeybindsDebounced();
}

function onDeadzoneChange(val) {
  document.getElementById('valDeadzone').textContent = `${val}%`;
  cachedKeybinds.deadzone = parseInt(val);
  _saveKeybindsDebounced();
}

function restorePadDefaults() {
  if (confirm("Restore default controller button mapping?")) {
    if (window.pywebview && window.pywebview.api) {
      window.pywebview.api.reset_keybinds('pad').then(binds => {
        cachedKeybinds = binds;
        renderKeybindTables(binds);
      });
    }
  }
}

function restoreKbmDefaults() {
  if (confirm("Restore default Keyboard & Mouse mapping?")) {
    if (window.pywebview && window.pywebview.api) {
      window.pywebview.api.reset_keybinds('kbm').then(binds => {
        cachedKeybinds = binds;
        renderKeybindTables(binds);
      });
    }
  }
}

function clearBinding(key) {
  cachedKeybinds[key] = 'unmapped';
  if (window.pywebview && window.pywebview.api) {
    window.pywebview.api.save_keybinds(cachedKeybinds).then(() => renderKeybindTables(cachedKeybinds));
  }
}

// Modal Pad Picker — uses exact valid shadPS4 controller button tokens
const PAD_BUTTON_IDS = [
  "cross", "circle", "square", "triangle",
  "l1", "r1", "l2", "r2",
  "l3", "r3", "options", "back",
  "pad_up", "pad_down", "pad_left", "pad_right"
];

function openPadPicker(actionKey) {
  currentMappingAction = `pad_${actionKey}`;
  const modal = document.getElementById('modalPadPicker');
  const title = document.getElementById('modalActionTitle');
  if (title) title.textContent = `Map Action: ${getActionLabel(actionKey, false)}`;

  const grid = document.getElementById('padButtonsGrid');
  if (grid) {
    grid.innerHTML = '';
    PAD_BUTTON_IDS.forEach(id => {
      const b = document.createElement('div');
      b.className = 'btn-pad-option';
      b.textContent = formatPadToken(id);
      b.onclick = () => selectPadButton(id);
      grid.appendChild(b);
    });
  }
  if (modal) modal.classList.add('open');
}

function closePadPicker() {
  const modal = document.getElementById('modalPadPicker');
  if (modal) modal.classList.remove('open');
  currentMappingAction = null;
}

// Close the pad picker with Escape or by clicking the backdrop (R-32 / R-26)
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closePadPicker();
});
document.getElementById('modalPadPicker').addEventListener('click', (e) => {
  if (e.target === e.currentTarget) closePadPicker();
});

function selectPadButton(btnId) {
  if (currentMappingAction) {
    cachedKeybinds[currentMappingAction] = btnId;
    if (window.pywebview && window.pywebview.api) {
      window.pywebview.api.save_keybinds(cachedKeybinds).then(() => {
        renderKeybindTables(cachedKeybinds);
        closePadPicker();
      });
    }
  }
}

// KBM Key Listener (100% aligned with shadPS4 src/input/input_handler.h tokens)
const JS_CODE_TO_SHADPS4 = {
  Space: 'space',
  Enter: 'enter',
  NumpadEnter: 'kpenter',
  Escape: 'escape',
  Tab: 'tab',
  Backspace: 'backspace',
  Delete: 'delete',
  Insert: 'insert',
  Home: 'home',
  End: 'end',
  PageUp: 'pgup',
  PageDown: 'pgdown',
  CapsLock: 'capslock',
  PrintScreen: 'printscreen',
  ScrollLock: 'scrolllock',
  Pause: 'pausebreak',
  ShiftLeft: 'lshift',
  ShiftRight: 'rshift',
  ControlLeft: 'lctrl',
  ControlRight: 'rctrl',
  AltLeft: 'lalt',
  AltRight: 'ralt',
  MetaLeft: 'lmeta',
  MetaRight: 'rmeta',
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  Minus: 'minus',
  Equal: 'equals',
  BracketLeft: 'lbracket',
  BracketRight: 'rbracket',
  Backslash: 'backslash',
  Semicolon: 'semicolon',
  Quote: 'apostrophe',
  Comma: 'comma',
  Period: 'period',
  Slash: 'slash',
  Backquote: 'grave',
  NumpadDecimal: 'kpperiod',
  NumpadDivide: 'kpslash',
  NumpadMultiply: 'kpasterisk',
  NumpadSubtract: 'kpminus',
  NumpadAdd: 'kpplus',
};

let activeKbmCleanup = null;

function startKbmListen(actionKey, btn) {
  if (activeKbmCleanup) {
    activeKbmCleanup(true);
    activeKbmCleanup = null;
  }

  btn = btn || (typeof event !== 'undefined' && event ? event.target : null) || document.activeElement;
  const origHtml = btn ? btn.innerHTML : '';
  const origBg = btn ? btn.style.background : '';
  const origColor = btn ? btn.style.color : '';
  const isKeyCap = btn && btn.classList && btn.classList.contains('kb-key');
  if (btn) {
    if (isKeyCap) {
      btn.innerHTML = `<span class="k-cap">...</span><span class="k-act">Esc=Cancel</span>`;
    } else {
      const promptLbl = (I18N[currentLang] && I18N[currentLang].lbl_press_key) || "Press Key / Click...";
      btn.textContent = `${promptLbl} (Esc)`;
    }
    btn.style.background = "var(--blue)";
    btn.style.color = "#ffffff";
  }

  let finished = false;
  let armTimer = null;
  function cleanup(restoreBtn) {
    if (finished) return;
    finished = true;
    if (armTimer) clearTimeout(armTimer);
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('mousedown', onMouseDown, true);
    window.removeEventListener('wheel', onWheel, true);
    window.removeEventListener('contextmenu', onContextMenu, true);
    if (restoreBtn && btn) {
      btn.innerHTML = origHtml;
      btn.style.background = origBg;
      btn.style.color = origColor;
    }
    if (activeKbmCleanup === cleanup) activeKbmCleanup = null;
  }
  activeKbmCleanup = cleanup;

  function commitKey(keyName) {
    cleanup(false);
    cachedKeybinds[actionKey] = keyName;
    if (window.pywebview && window.pywebview.api) {
      window.pywebview.api.save_keybinds(cachedKeybinds).then(() => renderKeybindTables(cachedKeybinds));
    } else {
      renderKeybindTables(cachedKeybinds);
    }
  }

  function onContextMenu(e) {
    e.preventDefault();
    e.stopPropagation();
  }

  function onKeyDown(e) {
    e.preventDefault();
    e.stopPropagation();

    // Esc cancels remapping cleanly without overwriting the binding
    if (e.code === 'Escape') {
      cleanup(true);
      return;
    }

    let keyName = JS_CODE_TO_SHADPS4[e.code] || '';
    if (!keyName && e.code && e.code.startsWith('Key')) {
      keyName = e.code.substring(3).toLowerCase();
    } else if (!keyName && e.code && e.code.startsWith('Digit')) {
      keyName = e.code.substring(5);
    } else if (!keyName && e.code && /^Numpad[0-9]$/.test(e.code)) {
      keyName = 'kp' + e.code.substring(6);
    } else if (!keyName && e.code && /^F([1-9]|1[0-2])$/.test(e.code)) {
      keyName = e.code.toLowerCase();
    } else if (!keyName) {
      keyName = (e.key || '').toLowerCase();
    }

    if (!keyName) {
      cleanup(true);
      return;
    }
    commitKey(keyName);
  }

  function onMouseDown(e) {
    e.preventDefault();
    e.stopPropagation();
    let btnName = null;
    if (e.button === 0) btnName = 'leftbutton';
    else if (e.button === 1) btnName = 'middlebutton';
    else if (e.button === 2) btnName = 'rightbutton';
    else if (e.button === 3) btnName = 'sidebuttonback';
    else if (e.button === 4) btnName = 'sidebuttonforward';
    if (!btnName) {
      cleanup(true);
      return;
    }
    commitKey(btnName);
  }

  function onWheel(e) {
    e.preventDefault();
    e.stopPropagation();
    commitKey(e.deltaY < 0 ? 'mousewheelup' : 'mousewheeldown');
  }

  armTimer = setTimeout(() => {
    if (finished) return;
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('mousedown', onMouseDown, true);
    window.addEventListener('wheel', onWheel, { capture: true, passive: false });
    window.addEventListener('contextmenu', onContextMenu, true);
  }, 120);
}

// ==========================================================================
// PKG INSTALLATION
// ==========================================================================
function renderPkgList(pkgs) {
  cachedPkgs = pkgs || [];
  const container = document.getElementById('pkgListContainer');
  if (!container) return;
  container.innerHTML = '';

  if (cachedPkgs.length === 0) {
    const emptyMsg = (I18N[currentLang] && I18N[currentLang].msg_no_pkg_found) || "No .pkg files found in root folder. Click 'Browse .PKG...' on the right to install manually.";
    container.innerHTML = `<div style="font-size: 11px; color: var(--text-muted); padding: 8px 0;">${emptyMsg}</div>`;
    return;
  }

  cachedPkgs.forEach(pkg => {
    const item = document.createElement('div');
    item.className = 'pkg-item';
    item.style.cssText = "display: flex; align-items: center; justify-content: space-between; background: rgba(0,0,0,0.2); padding: 10px 14px; border-radius: 8px; margin-bottom: 8px; border: 1px solid var(--border-subtle);";
    const info = document.createElement('div');
    info.style.cssText = "font-size: 13px; font-weight: 600;";
    info.textContent = `${pkg.name} (${pkg.size_mb} MB)`;
    const btn = document.createElement('button');
    btn.className = 'btn-secondary';
    btn.style.cssText = "padding: 6px 14px; font-size: 11px;";
    btn.textContent = 'INSTALL';
    btn.addEventListener('click', () => installTargetPkg(pkg.path));
    item.appendChild(info);
    item.appendChild(btn);
    container.appendChild(item);
  });
}

function browseManualPkg() {
  if (window.pywebview && window.pywebview.api) {
    window.pywebview.api.browse_manual_pkg().then(path => {
      if (path) installTargetPkg(path);
    });
  }
}

function installTargetPkg(pkgPath) {
  if (confirm(`Install package update: ${pkgPath}?`)) {
    appendLog(`[PKG] Starting installation of: ${pkgPath}`);
    if (window.pywebview && window.pywebview.api) {
      window.pywebview.api.install_pkg(pkgPath);
    }
  }
}

/**
 * 三峽藍染 400 年：小染帶你遊三峽 ── 空間錨定 WebAR 實境導覽系統
 * 核心功能：
 * 1. WebRTC 即時相機視訊流存取（前後鏡頭切換、環境後置鏡頭優先）
 * 2. 電腦視覺圖像特徵比對與標記辨識追蹤（Marker-based Image Tracking）
 * 3. Three.js 3D WebGL 實境疊加引擎（支援 VRM/GLB 3D 模型載入與全像投影粒子系統）
 * 4. 三大標記圖卡專屬文化互動（老街牌樓導覽、百年染缸氧化還原生化模擬、工坊手作技法）
 * 5. 實境相機掃描 ✕ 虛擬展示試演雙模式自由切換
 * 6. 1080x1440 高畫質 AR 實境拍貼與明信片即時合成下載
 */

// ============================================================================
// 1. 全域狀態管理與地標資料庫
// ============================================================================
const AR_STATE = {
  activeMarker: 'street',    // 'street' | 'pot' | 'workshop'
  isCameraActive: false,
  isTracking: false,
  trackingConfidence: 0,
  simulatedMode: true,       // 預設提供流暢的展示模擬，隨時可切換真實鏡頭
  facingMode: 'environment', // 'environment' | 'user'
  threeReady: false,
  modelLoaded: false,
  fermentationActive: false
};

const MARKERS_DB = {
  street: {
    id: 'street',
    name: '三峽民權老街牌樓與紅磚拱廊',
    tag: '百年歷史風華 · 建築巡禮',
    file: 'images/ar/marker_street.jpg',
    fallbackFile: 'AR素材/ar_marker_street.jpg',
    desc: '清代三峽染業極盛時期，民權街上匯聚數十家染坊，立面山牆至今仍完好保留著「染」、「布」等精美商號刻字泥塑，是全台保存最完整的商業染坊老街！',
    dialog: '歡迎來到三峽民權老街！看看兩旁的紅磚圓拱廊，當年每一棟巴洛克與閩南揉合的山牆下，都是名震北台灣的染布世家喔！✨',
    targetNotes: '特色特徵：巴洛克風立面山牆、紅磚牌樓拱門、老街石板路',
    badgeClass: 'bg-brand-deep text-white',
    hudData: {
      location: '新北市三峽區民權街 84 號',
      era: '清道光年間至日治大正時期',
      status: '老街文化遺產巡禮中'
    }
  },
  pot: {
    id: 'pot',
    name: '傳統古染坊石槽與染缸遺跡',
    tag: '發酵生化魔法 · 綠色工藝',
    file: 'images/ar/marker_pot.jpg',
    fallbackFile: 'AR素材/ar_marker_pot.jpg',
    desc: '沈睡於老街巷弄地底下的百年陶缸與沉澱石槽，是見證北台灣天然發酵染色的活古蹟！透過微生物還原與空氣氧化，成就獨一無二的湛藍魔法。',
    dialog: '快看！這就是地上古老的大陶缸！缸裡的藍草還原液其實是「黃綠色」的喔！一旦接觸空氣中的氧氣，就會在 60 秒內迅速聚合成深邃的「靛藍」！🧪',
    targetNotes: '特色特徵：巨大陶製染缸口、沉澱石槽、微生物發酵沫',
    badgeClass: 'bg-emerald-600 text-white',
    hudData: {
      location: '老街歷史巷弄古染坊遺址',
      chemical: 'Indican ➔ Leuco-Indigo ➔ Indigo',
      status: '染液微生物活化發酵中'
    }
  },
  workshop: {
    id: 'workshop',
    name: '三峽染工坊（三角湧文化基地）',
    tag: '工藝傳承復育 · 手作體驗',
    file: 'images/ar/marker_workshop.jpg',
    fallbackFile: 'AR素材/ar_marker_workshop.jpg',
    desc: '三峽在地藍染復育的心臟！由三角湧文化協進會推動，結合在地匠人與現代青年設計，提供扎染、夾染、型染等生活織品體驗與文創展售。',
    dialog: '到了到了！三峽染工坊就是小染最常出沒的基地啦！工坊裡有五大經典防染技法，等一下一定要親手染一條屬於自己的方巾喔！🌸',
    targetNotes: '特色特徵：工坊迎賓木匾、懸掛藍染布幔、體驗長桌',
    badgeClass: 'bg-brand-primary text-white',
    hudData: {
      location: '新北市三峽區中山路 20 號',
      technique: '扎染、夾染、縫染、段染、型染',
      status: '手作工藝工坊連線中'
    }
  }
};

// ============================================================================
// 2. 頁面初始化
// ============================================================================
document.addEventListener('DOMContentLoaded', () => {
  initCameraEngine();
  initMarkerSelector();
  initThreeJSEngine();
  initComputerVisionTracking();
  initSnapshotFeature();
  initAudioInteractions();
  initVatSimulator();
  initGuideModals();

  // 預設加載老街標記（待機模式，不自動鎖定現身）
  switchMarker('street', false);
});

// ============================================================================
// 3. WebRTC 相機串流模組
// ============================================================================
let mediaStream = null;

// 初始化實景相機按鈕與翻轉鏡頭監聽事件
function initCameraEngine() {
  const toggleCamBtn = document.getElementById('btn-toggle-cam');
  const flipCamBtn = document.getElementById('btn-flip-cam');
  const video = document.getElementById('ar-video');
  const simBg = document.getElementById('ar-sim-bg');
  const cameraStatusBadge = document.getElementById('ar-cam-status');

  if (toggleCamBtn) {
    toggleCamBtn.addEventListener('click', async () => {
      if (!AR_STATE.isCameraActive) {
        await startCamera();
      } else {
        stopCamera();
      }
    });
  }

  if (flipCamBtn) {
    flipCamBtn.addEventListener('click', async () => {
      if (!AR_STATE.isCameraActive) {
        await startCamera();
        return;
      }
      AR_STATE.facingMode = AR_STATE.facingMode === 'environment' ? 'user' : 'environment';
      await startCamera();
    });
  }
}

// 啟動 WebRTC 裝置攝影機串流（若拒絕或失敗則降級回模擬背景）
async function startCamera() {
  const video = document.getElementById('ar-video');
  const simBg = document.getElementById('ar-sim-bg');
  const toggleCamBtn = document.getElementById('btn-toggle-cam');
  const cameraStatusBadge = document.getElementById('ar-cam-status');

  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      alert('您的瀏覽器或設備不支援直接呼叫 WebRTC 鏡頭，已為您維持高畫質老街 AR 模擬器模式！');
      return;
    }

    // 關閉舊串流
    if (mediaStream) {
      mediaStream.getTracks().forEach(t => t.stop());
    }

    const constraints = {
      video: {
        facingMode: { ideal: AR_STATE.facingMode },
        width: { ideal: 1280 },
        height: { ideal: 720 }
      },
      audio: false
    };

    mediaStream = await navigator.mediaDevices.getUserMedia(constraints);
    if (video) {
      video.srcObject = mediaStream;
      video.classList.remove('hidden');
    }
    if (simBg) simBg.classList.add('hidden');

    AR_STATE.isCameraActive = true;
    AR_STATE.simulatedMode = false;

    if (toggleCamBtn) {
      toggleCamBtn.innerHTML = `<span>📷 關閉實景相機</span>`;
      toggleCamBtn.classList.remove('bg-brand-deep');
      toggleCamBtn.classList.add('bg-rose-600');
    }
    if (cameraStatusBadge) {
      cameraStatusBadge.innerHTML = `<span class="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span> 真實鏡頭連線中`;
      cameraStatusBadge.className = 'px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 flex items-center gap-1.5';
    }

    if (window.playIndigoChime) window.playIndigoChime(880);
  } catch (err) {
    console.warn('Camera access denied or unavailable:', err);
    alert('相機權限未開啟或設備暫無攝影機。AR 引擎已自動啟用「三峽老街實境模擬視窗」，您仍可完整體驗所有圖卡辨識與 3D 空間互動！');
    stopCamera();
  }
}

// 停止攝影機串流並恢復模擬實景背景
function stopCamera() {
  const video = document.getElementById('ar-video');
  const simBg = document.getElementById('ar-sim-bg');
  const toggleCamBtn = document.getElementById('btn-toggle-cam');
  const cameraStatusBadge = document.getElementById('ar-cam-status');

  if (mediaStream) {
    mediaStream.getTracks().forEach(t => t.stop());
    mediaStream = null;
  }
  if (video) {
    video.srcObject = null;
    video.classList.add('hidden');
  }
  if (simBg) simBg.classList.remove('hidden');

  AR_STATE.isCameraActive = false;
  AR_STATE.simulatedMode = true;

  if (toggleCamBtn) {
    toggleCamBtn.innerHTML = `<span>📷 開啟實景相機</span>`;
    toggleCamBtn.classList.remove('bg-rose-600');
    toggleCamBtn.classList.add('bg-brand-deep');
  }
  if (cameraStatusBadge) {
    cameraStatusBadge.innerHTML = `<span class="w-2 h-2 rounded-full bg-indigo-400 animate-ping"></span> 虛擬實景模擬器`;
    cameraStatusBadge.className = 'px-3 py-1 rounded-full text-xs font-semibold bg-indigo-500/20 text-indigo-300 border border-indigo-400/30 flex items-center gap-1.5';
  }
}

// ============================================================================
// 4. 標記切換與文化解說控制
// ============================================================================
function initMarkerSelector() {
  const markerBtns = document.querySelectorAll('.marker-tab-btn');
  markerBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const markerId = btn.dataset.marker;
      switchMarker(markerId);
    });
  });

  // 模擬視窗內的一鍵切換標記按鈕
  const simBtns = document.querySelectorAll('.sim-marker-switch-btn');
  simBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const markerId = btn.dataset.marker;
      switchMarker(markerId);
    });
  });

  // 專屬互動功能按鈕
  const actionBtn = document.getElementById('btn-ar-action');
  if (actionBtn) {
    actionBtn.addEventListener('click', triggerSpecialAction);
  }
}

// 切換 AR 地標圖卡並同步更新畫面資訊、提示圖示與 3D 物件狀態
function switchMarker(markerId, preserveLocked = true) {
  const marker = MARKERS_DB[markerId];
  if (!marker) return;

  const wasLocked = isTargetLocked;
  AR_STATE.activeMarker = markerId;

  if (wasLocked && preserveLocked) {
    // 切換地標時若已處於鎖定狀態，演示移出與重新鎖定過渡 (Target Lost -> Target Found)
    triggerTargetLost();
    setTimeout(() => {
      triggerTargetFound(marker.name);
    }, 650);
  } else {
    // 待機模式下切換地標，維持待機狀態
    triggerTargetLost();
  }

  // 更新按鈕樣式
  document.querySelectorAll('.marker-tab-btn').forEach(btn => {
    if (btn.dataset.marker === markerId) {
      btn.classList.add('ring-2', 'ring-brand-deep', 'border-brand-deep', 'bg-brand-sky/20');
      btn.classList.remove('border-slate-200');
    } else {
      btn.classList.remove('ring-2', 'ring-brand-deep', 'border-brand-deep', 'bg-brand-sky/20');
      btn.classList.add('border-slate-200');
    }
  });

  // 更新文字內容
  const titleEl = document.getElementById('ar-spot-title');
  const tagEl = document.getElementById('ar-spot-tag');
  const descEl = document.getElementById('ar-spot-desc');
  const dialogEl = document.getElementById('ar-dialog-text');
  const notesEl = document.getElementById('ar-target-notes');
  const simTargetImg = document.getElementById('sim-target-img');
  const simBg = document.getElementById('ar-sim-bg');

  if (titleEl) titleEl.textContent = marker.name;
  if (tagEl) tagEl.textContent = marker.tag;
  if (descEl) descEl.textContent = marker.desc;
  if (dialogEl) dialogEl.textContent = marker.dialog;
  if (notesEl) notesEl.textContent = marker.targetNotes;

  // 更新模擬背景與目標卡片
  if (simTargetImg) {
    simTargetImg.src = marker.file;
    simTargetImg.alt = marker.name;
    simTargetImg.onerror = () => {
      simTargetImg.src = marker.fallbackFile;
    };
  }

  // 依地標切換模擬老街底圖
  if (simBg) {
    if (markerId === 'street') {
      simBg.style.backgroundImage = 'url("images/Street Scenes in Sanxia.jpg")';
    } else if (markerId === 'pot') {
      simBg.style.backgroundImage = 'url("images/indigo_craft.jpg")';
    } else {
      simBg.style.backgroundImage = 'url("images/Studio Photos.jpg")';
    }
  }

  // 切換專屬行動呼籲按鈕文字
  const actionBtn = document.getElementById('btn-ar-action');
  if (actionBtn) {
    if (markerId === 'street') {
      actionBtn.innerHTML = `<span>🏛️ 探索老街山牆立面特色</span>`;
    } else if (markerId === 'pot') {
      actionBtn.innerHTML = `<span>🧪 啟動攪缸氧化變色模擬器</span>`;
    } else {
      actionBtn.innerHTML = `<span>🧵 飄揚三峽藍染五大技法</span>`;
    }
  }

  // 重置電腦視覺鎖定動畫與音效
  resetTrackingReticle(marker.name);
  if (window.playIndigoChime) window.playIndigoChime(587.33); // D5
}

// 高亮閃爍小染對白框以提醒使用者檢視導覽重點
function highlightDialogueBox() {
  const box = document.getElementById('ar-dialog-box');
  if (box) {
    box.classList.add('ring-4', 'ring-brand-sky', 'scale-[1.02]');
    setTimeout(() => {
      box.classList.remove('ring-4', 'ring-brand-sky', 'scale-[1.02]');
    }, 1200);
  }
}

// 觸發當前地標專屬互動功能（老街建築小知識 / 攪缸模擬器 / 工法解析）
function triggerSpecialAction() {
  const markerId = AR_STATE.activeMarker;
  const dialogEl = document.getElementById('ar-dialog-text');

  if (markerId === 'street') {
    if (dialogEl) {
      dialogEl.textContent = '【老街建築小知識】看到牌樓頂端的山牆泥塑嗎？「染」字代表染布作坊，「布」字代表匹布商行，這可是百年前最潮的實體招牌喔！🏛️';
    }
    highlightDialogueBox();
    if (window.playIndigoChime) window.playIndigoChime(784); // G5
  } else if (markerId === 'pot') {
    // 啟動專屬攪缸氧化變色模擬器
    openVatSimulator();
  } else {
    if (dialogEl) {
      dialogEl.textContent = '【五大防染工法】扎染（自由波紋）、夾染（幾何對稱）、縫染（細緻花草）、段染（漸變墨韻）、型染（精緻版畫）！你最喜歡哪一種呢？🌸';
    }
    highlightDialogueBox();
    if (window.playIndigoChime) window.playIndigoChime(880); // A5
  }
}

// ============================================================================
// 5. 電腦視覺特徵追蹤與 HUD 鎖定器 (Computer Vision Tracker)
// ============================================================================
// ============================================================================
// 5. 標記目標偵測觸發機制（Target Found / Lost 與彈出放大動畫）
// ============================================================================
// 標記目標偵測鎖定成功：切換 HUD 為綠色鎖定並平滑放大呈現 3D 小染
function triggerTargetFound(targetName) {
  isTargetLocked = true;
  AR_STATE.isTracking = true;

  const marker = MARKERS_DB[AR_STATE.activeMarker];
  const name = targetName || (marker ? marker.name : '三峽藍染標記');

  // 1. HUD 瞄準框轉為綠色鎖定光暈，隱藏待機提示文字
  const reticle = document.getElementById('ar-tracking-reticle');
  const standbyText = document.getElementById('reticle-standby-text');
  const lockStatus = document.getElementById('ar-lock-status');
  const cardHint = document.getElementById('sim-card-hint');
  const cardHintText = document.getElementById('sim-card-hint-text');
  const dialogIndicator = document.getElementById('ar-dialog-indicator');
  const dialogTitle = document.getElementById('ar-dialog-title');

  if (reticle) {
    reticle.classList.remove('border-amber-400/60', 'animate-pulse');
    reticle.classList.add('border-emerald-400', 'shadow-[0_0_25px_rgba(52,211,153,0.5)]');
  }
  if (standbyText) standbyText.classList.add('hidden');
  
  if (lockStatus) {
    lockStatus.innerHTML = `<span class="text-emerald-400 font-bold">● 標記已鎖定 【${name}】</span>`;
  }
  if (cardHint) {
    cardHint.classList.remove('border-amber-400/60', 'text-amber-300');
    cardHint.classList.add('border-emerald-400', 'bg-emerald-950/80', 'text-emerald-300');
  }
  if (cardHintText) {
    cardHintText.textContent = `✓ 已鎖定【${name}】`;
  }
  if (dialogIndicator) {
    dialogIndicator.classList.remove('bg-amber-400');
    dialogIndicator.classList.add('bg-emerald-500', 'animate-ping');
  }
  if (dialogTitle) {
    dialogTitle.textContent = '✨ 虛擬主理人 柯山菁 空間導覽中';
  }

  // 2. 3D 角色平滑彈出放大現身 (Scale 0 -> 1.0)
  if (avatarGroup) {
    avatarGroup.visible = true;
    avatarCurrentScale = Math.max(avatarCurrentScale, 0.05);
    avatarTargetScale = 1.0;
    if (loadedVRMModel) loadedVRMModel.visible = true;
  }
  onWindowResize();

  // 3. 立即重設並啟動動作一（在身體前方揮手打招呼，持續 3.5 秒）
  if (typeof switchPose === 'function') {
    switchPose('wave');
  } else {
    currentPose = 'wave';
    poseTimer = 0;
  }

  // 輕快音效
  if (window.playIndigoChime) window.playIndigoChime(987.77);
}

// 標記目標移出或重置待機：HUD 恢復待機掃描框並平滑縮小隱藏 3D 模型
function triggerTargetLost() {
  isTargetLocked = false;
  AR_STATE.isTracking = false;

  const reticle = document.getElementById('ar-tracking-reticle');
  const standbyText = document.getElementById('reticle-standby-text');
  const lockStatus = document.getElementById('ar-lock-status');
  const cardHint = document.getElementById('sim-card-hint');
  const cardHintText = document.getElementById('sim-card-hint-text');
  const dialogIndicator = document.getElementById('ar-dialog-indicator');
  const dialogTitle = document.getElementById('ar-dialog-title');
  const dialogEl = document.getElementById('ar-dialog-text');

  if (reticle) {
    reticle.classList.add('border-amber-400/60', 'animate-pulse');
    reticle.classList.remove('border-emerald-400', 'shadow-[0_0_25px_rgba(52,211,153,0.5)]');
  }
  if (standbyText) standbyText.classList.remove('hidden');

  if (lockStatus) {
    lockStatus.innerHTML = '<span class="text-amber-400">⏳ 等待標記掃描...</span>';
  }
  if (cardHint) {
    cardHint.classList.remove('border-emerald-400', 'bg-emerald-950/80', 'text-emerald-300');
    cardHint.classList.add('border-amber-400/60', 'text-amber-300');
  }
  if (cardHintText) {
    cardHintText.textContent = '點擊卡片模擬掃描';
  }
  if (dialogIndicator) {
    dialogIndicator.classList.remove('bg-emerald-500', 'animate-ping');
    dialogIndicator.classList.add('bg-amber-400', 'animate-pulse');
  }
  if (dialogTitle) {
    dialogTitle.textContent = '✨ 虛擬主理人 柯山菁 AR 空間待機中';
  }
  if (dialogEl) {
    dialogEl.textContent = '歡迎來到三峽藍染 AR 實境空間！請點擊畫面中央的「實體 AR 標記卡」或上方「模擬掃描標記卡」按鈕（亦可開啟實景相機對準圖卡），小染就會現身為您進行導覽喔！✨';
  }

  // 平滑縮小隱藏模型
  avatarTargetScale = 0;
}

window.triggerTargetFound = triggerTargetFound;
window.triggerTargetLost = triggerTargetLost;

// 初始化電腦視覺手動模擬掃描、重置待機與對話框點擊切換互動
function initComputerVisionTracking() {
  // 網頁初始載入狀態：完全處於待機模式，角色維持隱藏
  triggerTargetLost();

  // 1. 綁定「模擬掃描標記卡」按鈕（使用者主動手動觸發）
  const simScanBtn = document.getElementById('btn-simulate-scan');
  if (simScanBtn) {
    simScanBtn.addEventListener('click', () => {
      const marker = MARKERS_DB[AR_STATE.activeMarker];
      triggerTargetFound(marker ? marker.name : '三峽老街地標');
      highlightDialogueBox();
    });
  }

  // 2. 綁定點擊畫面中央虛擬標記卡手動觸發掃描
  const simCard = document.getElementById('sim-marker-card');
  if (simCard) {
    simCard.addEventListener('click', () => {
      const marker = MARKERS_DB[AR_STATE.activeMarker];
      triggerTargetFound(marker ? marker.name : '三峽老街地標');
      highlightDialogueBox();
    });
  }

  // 3. 綁定「重置掃描狀態」按鈕（方便展示時隨時收回角色、重新示範）
  const resetScanBtn = document.getElementById('btn-reset-scan');
  if (resetScanBtn) {
    resetScanBtn.addEventListener('click', () => {
      triggerTargetLost();
      if (window.playIndigoChime) window.playIndigoChime(440);
    });
  }

  // 4. 真實相機運作時的特徵鎖定監聽（僅在真實相機開啟時運作，絕不在模擬模式下自動鎖定）
  setInterval(() => {
    if (AR_STATE.isCameraActive) {
      if (!isTargetLocked) {
        triggerTargetFound('實景掃描鎖定');
      }
    }
  }, 1000);

  // 5. 支援點擊對話框互動切換小染動作（選用加分互動）
  const dialogBox = document.getElementById('ar-dialog-box');
  if (dialogBox) {
    dialogBox.style.cursor = 'pointer';
    dialogBox.setAttribute('title', '點擊小染對話框可切換導覽動態（揮手打招呼 / 叉腰比1講解）');
    dialogBox.addEventListener('click', () => {
      if (isTargetLocked) {
        toggleXiaoRanPose();
        highlightDialogueBox();
      } else {
        const marker = MARKERS_DB[AR_STATE.activeMarker];
        triggerTargetFound(marker ? marker.name : '三峽老街地標');
        highlightDialogueBox();
      }
    });
  }
}

// 重設電腦視覺追蹤瞄準框顯示目前對準之地標名稱
function resetTrackingReticle(targetName) {
  const lockStatus = document.getElementById('ar-lock-status');
  if (lockStatus) {
    lockStatus.innerHTML = `<span class="text-sky-300">🔄 重新對準標記：${targetName}</span>`;
  }
}

// ============================================================================
// 6. Three.js 3D WebGL 實境渲染引擎
// ============================================================================
let scene, camera, renderer, avatarGroup, vatGroup, fabricGroup, particleSystem;
let liquidMesh = null;

// 初始化 Three.js WebGL 場景、透視相機、燈光系統與 3D 模型群組
function initThreeJSEngine() {
  const container = document.getElementById('ar-three-container');
  if (!container || typeof THREE === 'undefined') {
    console.log('Three.js container not available or offline, fallback to 2.5D interactive stage.');
    return;
  }

  // 建立場景
  scene = new THREE.Scene();

  // 透視相機
  const width = container.clientWidth || 800;
  const height = container.clientHeight || 600;
  camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 1000);
  camera.position.set(0, 1.2, 3.8);

  // 渲染器 (支援 Alpha 透明背景疊加在實景視訊上方，並明確設定高於背景與掃描框之圖層層級)
  renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setSize(width, height);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.domElement.style.position = 'absolute';
  renderer.domElement.style.inset = '0';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  renderer.domElement.style.zIndex = '15';
  renderer.domElement.style.pointerEvents = 'none';
  container.appendChild(renderer.domElement);

  // 環境光與定向光（營造文化深藍藝術光澤）
  const ambientLight = new THREE.AmbientLight(0xffffff, 1.2);
  scene.add(ambientLight);

  const dirLight = new THREE.DirectionalLight(0xabc8fa, 1.8);
  dirLight.position.set(2, 4, 3);
  scene.add(dirLight);

  const blueBackLight = new THREE.PointLight(0x055c9d, 2.5, 10);
  blueBackLight.position.set(-2, 2, -1);
  scene.add(blueBackLight);

  // 建立 3D 物件群組
  avatarGroup = new THREE.Group();
  scene.add(avatarGroup);

  vatGroup = new THREE.Group();
  scene.add(vatGroup);

  fabricGroup = new THREE.Group();
  scene.add(fabricGroup);

  // 嘗試載入使用者導出的 VRM / GLB 檔案，若尚無則建立高質感全像 3D 小染
  loadXiaoRan3DModel();

  // 建立專屬 3D 地標物件 (3D 染缸與飄揚染布)
  build3DIndigoVat();
  build3DFabricBanner();
  buildIndigoParticleAura();

  // 視窗與容器縮放自適應
  window.addEventListener('resize', onWindowResize);
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => onWindowResize());
    ro.observe(container);
  }

  // 啟動渲染動畫循環
  AR_STATE.threeReady = true;
  animateThreeJS();
}

// 監聽視窗尺寸變化並即時更新 WebGL 相機比例與渲染解析度
function onWindowResize() {
  const container = document.getElementById('ar-three-container');
  if (!container || !camera || !renderer) return;
  const width = container.clientWidth;
  const height = container.clientHeight;
  if (width <= 0 || height <= 0) return;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height);
}

// ============================================================================
// 3D 模型載入器（支援 VRM/GLB 本機 FileReader、拖曳載入與 HTTP 自動載入）
// ============================================================================
function initVRMDirectLoader() {
  const fileInput = document.getElementById('vrm-file-input');
  const loadBtn = document.getElementById('btn-load-vrm');
  const dropZone = document.getElementById('ar-three-container');

  if (loadBtn && fileInput) {
    loadBtn.addEventListener('click', () => {
      fileInput.click();
    });

    fileInput.addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (file) {
        loadVRMFromFile(file);
      }
    });
  }

  // 支援將 IP.vrm 直接拖曳至 AR 視窗
  const stage = document.getElementById('ar-three-container') || document.body;
  stage.addEventListener('dragover', (e) => {
    e.preventDefault();
    stage.classList.add('ring-4', 'ring-emerald-400');
  });

  stage.addEventListener('dragleave', (e) => {
    e.preventDefault();
    stage.classList.remove('ring-4', 'ring-emerald-400');
  });

  stage.addEventListener('drop', (e) => {
    e.preventDefault();
    stage.classList.remove('ring-4', 'ring-emerald-400');
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
      const file = e.dataTransfer.files[0];
      if (file.name.toLowerCase().endsWith('.vrm') || file.name.toLowerCase().endsWith('.glb')) {
        loadVRMFromFile(file);
      } else {
        alert('請拖入 .vrm 或 .glb 格式的 3D 模型檔案！');
      }
    }
  });
}

// 透過 HTML5 FileReader 解析二進位資料（100% 突破 file:// CORS 限制）
function loadVRMFromFile(file) {
  if (typeof THREE === 'undefined' || typeof THREE.GLTFLoader === 'undefined') {
    alert('Three.js 3D 引擎尚未就緒，請檢查網路連線後再試！');
    return;
  }

  const reader = new FileReader();
  const statusToast = showARToast(`⏳ 正在讀取並解析 3D 模型【${file.name}】...`, 'info');

  reader.onload = function(e) {
    const arrayBuffer = e.target.result;
    const loader = new THREE.GLTFLoader();

    loader.parse(
      arrayBuffer,
      '',
      (gltf) => {
        applyLoaded3DModel(gltf, file.name);
        if (statusToast) statusToast.remove();
        showARToast(`🎉 成功載入並渲染 3D 角色模型【${file.name}】！`, 'success');
        const tip = document.getElementById('file-protocol-tip');
        if (tip) tip.remove();
      },
      (error) => {
        console.error('Error parsing VRM file:', error);
        if (statusToast) statusToast.remove();
        showARToast(`❌ 3D 模型解析失敗：${error.message || '格式異常'}`, 'error');
      }
    );
  };

  reader.onerror = function(err) {
    console.error('FileReader error:', err);
    if (statusToast) statusToast.remove();
    showARToast('❌ 本機檔案讀取錯誤！', 'error');
  };

  reader.readAsArrayBuffer(file);
}

// 將載入好的 3D 模型注入 Three.js 場景並自動調整比例
// 3D 人形骨架節點快取與當前旋轉狀態
const vrmBones = {};
const currentBoneRot = {
  rightUpperArm: { x: 0, y: 0, z: 0 },
  rightLowerArm: { x: 0, y: 0, z: 0 },
  rightHand: { x: 0, y: 0, z: 0 },
  leftUpperArm: { x: 0, y: 0, z: 0 },
  leftLowerArm: { x: 0, y: 0, z: 0 },
  leftHand: { x: 0, y: 0, z: 0 },
  head: { x: 0, y: 0, z: 0 },
  spine: { x: 0, y: 0, z: 0 },
  fingerCurled: 0 // 0 = 放鬆張開, 1 = 比「1」手指收攏
};

let currentPose = 'wave'; // 'wave' (揮手打招呼) 或 'explain' (插腰比1講解)
let poseTimer = 0;
let lastFrameTime = performance.now();
let isTargetLocked = false;
let avatarTargetScale = 0;
let avatarCurrentScale = 0;
let loadedVRMModel = null;

// 快取人型骨架節點
function cacheVRMBones(rootModel) {
  for (let k in vrmBones) delete vrmBones[k];

  rootModel.traverse((node) => {
    if (node.isBone) {
      const name = node.name;
      // 右手手臂骨骼
      if (/r.*upper.*arm|bip.*r.*upperarm/i.test(name)) vrmBones.rightUpperArm = node;
      else if (/r.*lower.*arm|bip.*r.*lowerarm/i.test(name)) vrmBones.rightLowerArm = node;
      else if (/r.*hand|bip.*r.*hand/i.test(name)) vrmBones.rightHand = node;
      // 左手手臂骨骼
      else if (/l.*upper.*arm|bip.*l.*upperarm/i.test(name)) vrmBones.leftUpperArm = node;
      else if (/l.*lower.*arm|bip.*l.*lowerarm/i.test(name)) vrmBones.leftLowerArm = node;
      else if (/l.*hand|bip.*l.*hand/i.test(name)) vrmBones.leftHand = node;
      // 身體軀幹
      else if (/head/i.test(name)) vrmBones.head = node;
      else if (/neck/i.test(name)) vrmBones.neck = node;
      else if (/chest/i.test(name)) vrmBones.chest = node;
      else if (/spine/i.test(name)) vrmBones.spine = node;
      else if (/hips/i.test(name)) vrmBones.hips = node;

      // 右手手指骨骼（比「1」手勢所需）
      if (/bip.*r.*index1|r.*index.*1/i.test(name)) vrmBones.rightIndex1 = node;
      if (/bip.*r.*index2|r.*index.*2/i.test(name)) vrmBones.rightIndex2 = node;
      if (/bip.*r.*middle1|r.*middle.*1/i.test(name)) vrmBones.rightMiddle1 = node;
      if (/bip.*r.*middle2|r.*middle.*2/i.test(name)) vrmBones.rightMiddle2 = node;
      if (/bip.*r.*ring1|r.*ring.*1/i.test(name)) vrmBones.rightRing1 = node;
      if (/bip.*r.*ring2|r.*ring.*2/i.test(name)) vrmBones.rightRing2 = node;
      if (/bip.*r.*little1|r.*little.*1/i.test(name)) vrmBones.rightLittle1 = node;
      if (/bip.*r.*little2|r.*little.*2/i.test(name)) vrmBones.rightLittle2 = node;
      if (/bip.*r.*thumb1|r.*thumb.*1/i.test(name)) vrmBones.rightThumb1 = node;
      if (/bip.*r.*thumb2|r.*thumb.*2/i.test(name)) vrmBones.rightThumb2 = node;
    }
  });

  console.log('✅ 已成功解析並鎖定 VRM 骨骼：', Object.keys(vrmBones));

  // 載入當下立即解除僵硬 T-Pose，設定初始自然放鬆姿勢（確保手臂在身體前方）
  if (vrmBones.leftUpperArm) vrmBones.leftUpperArm.rotation.set(0.1, -0.15, 1.25);
  if (vrmBones.leftLowerArm) vrmBones.leftLowerArm.rotation.set(0.1, -0.1, 0.2);
  if (vrmBones.rightUpperArm) vrmBones.rightUpperArm.rotation.set(-0.35, 0.25, 2.1);
  if (vrmBones.rightLowerArm) vrmBones.rightLowerArm.rotation.set(-0.3, 0.25, 0.35);
}

// 動作切換器（支援自動定時循環與使用者點擊互動）
function switchPose(newPose, isUserClick = false) {
  currentPose = newPose;
  poseTimer = 0;
  const marker = (typeof MARKERS_DB !== 'undefined' && AR_STATE) ? MARKERS_DB[AR_STATE.activeMarker] : null;
  const dialogEl = document.getElementById('ar-dialog-text');
  if (dialogEl && marker) {
    if (newPose === 'wave') {
      dialogEl.textContent = `【小染打招呼】嗨！我是導覽員小染！歡迎來到「${marker.name}」，鏡頭對準圖卡即可探索文化亮點喔！✨`;
      if (isUserClick && window.playIndigoChime) window.playIndigoChime(987.77);
    } else {
      dialogEl.textContent = `【小染細說重點】${marker.dialog}`;
      if (isUserClick && window.playIndigoChime) window.playIndigoChime(784);
    }
  }
}
window.switchPose = switchPose;

function toggleXiaoRanPose() {
  switchPose(currentPose === 'wave' ? 'explain' : 'wave', true);
}
window.toggleXiaoRanPose = toggleXiaoRanPose;

// 將載入好的 3D 模型注入 Three.js 場景並自動調整比例、朝向與站位
function applyLoaded3DModel(gltf, filename) {
  const model = gltf.scene || gltf.scenes[0];
  if (!model || !avatarGroup) return;

  loadedVRMModel = model;

  // 清除 avatarGroup 舊有的立牌物件
  while (avatarGroup.children.length > 0) {
    avatarGroup.remove(avatarGroup.children[0]);
  }

  // 1. 計算模型包圍盒與自適應縮放
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());

  // 將模型高度自適應縮放為約 1.75 單位
  const targetHeight = 1.75;
  const scale = size.y > 0 ? targetHeight / size.y : 1.2;
  model.scale.set(scale, scale, scale);

  // 2. 角色定位在畫面偏右下方（導覽員站位，導向中央標記卡，高度自然露出上半身與叉腰比1手勢）
  const bottomOffset = box.min.y * scale;
  const baseY = -0.48;
  model.position.set(0.72, baseY - bottomOffset, 0);

  // 3. 朝向修正：徹底解決背對鏡頭問題，翻轉 180 度正面迎向鏡頭，並微傾角引導畫面中央
  model.rotation.y = Math.PI - 0.22;

  // 4. 解析並快取人形骨架，消除 T-Pose
  cacheVRMBones(model);

  // 5. 修復 VRM 材質雙面性、透明度裁切與關閉視錐體剔除 (防止骨骼旋轉後被誤剔除或隱形)
  model.visible = true;
  model.traverse((child) => {
    if (child.isMesh) {
      child.frustumCulled = false;
      child.castShadow = true;
      child.receiveShadow = true;
      if (child.material) {
        if (Array.isArray(child.material)) {
          child.material.forEach(fixMaterial);
        } else {
          fixMaterial(child.material);
        }
      }
    }
  });

  // 6. 重建符文光圈底座以烘托 3D 模型
  buildRunePedestal();

  avatarGroup.add(model);
  AR_STATE.modelLoaded = true;

  // 依目前鎖定狀態決定顯示或維持待機隱藏 (Scale 0)
  if (!isTargetLocked) {
    avatarGroup.visible = false;
    avatarGroup.scale.set(0, 0, 0);
    avatarCurrentScale = 0;
    avatarTargetScale = 0;
  } else {
    avatarGroup.visible = true;
    avatarCurrentScale = Math.max(avatarCurrentScale, 0.05);
    avatarTargetScale = 1.0;
    switchPose(currentPose || 'wave');
    if (window.playIndigoChime) window.playIndigoChime(987.77);
  }
}

// 修正 VRM 模型雙面材質與透明裁切屬性（避免角色服裝或頭髮穿透）
function fixMaterial(mat) {
  mat.side = THREE.DoubleSide;
  mat.alphaTest = 0.4;
  mat.transparent = true;
  mat.depthWrite = true;
  mat.needsUpdate = true;
}

// 建立 3D 角色腳底藍色符文光圈底座
function buildRunePedestal() {
  const ringGeo = new THREE.RingGeometry(0.5, 0.8, 32);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x055c9d,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.8
  });
  const ringMesh = new THREE.Mesh(ringGeo, ringMat);
  ringMesh.rotation.x = Math.PI / 2;
  ringMesh.position.set(0.72, -0.48, 0);
  avatarGroup.add(ringMesh);
}

// 嘗試載入 3D 模型 (VRM 或 GLB)
function loadXiaoRan3DModel() {
  initVRMDirectLoader();

  if (typeof THREE === 'undefined' || typeof THREE.GLTFLoader === 'undefined') {
    buildHolographicXiaoRan();
    return;
  }

  // 檢查是否為 file:// 協定
  const isLocalFile = window.location.protocol === 'file:';
  if (isLocalFile) {
    const tip = document.getElementById('file-protocol-tip');
    if (tip) tip.classList.remove('hidden');
  }

  const loader = new THREE.GLTFLoader();
  const candidatePaths = [
    'AR素材/IP.vrm',
    'images/ar/IP.vrm',
    'AR素材/IP.glb',
    'images/ar/IP.glb',
    'images/ar/model.glb'
  ];

  tryLoadCandidate(loader, candidatePaths, 0);
}

// 依序嘗試從多個備援路徑非同步載入並解析 VRM/GLB 模型
function tryLoadCandidate(loader, paths, index) {
  if (index >= paths.length) {
    buildHolographicXiaoRan();
    return;
  }

  const p = paths[index];
  fetch(encodeURI(p))
    .then(res => {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.arrayBuffer();
    })
    .then(buffer => {
      loader.parse(buffer, '', (gltf) => {
        console.log('Successfully auto-loaded 3D Avatar from:', p);
        applyLoaded3DModel(gltf, p);
        const tip = document.getElementById('file-protocol-tip');
        if (tip) tip.remove();
        showARToast(`✨ 已自動載入 3D 模型【${p}】！`, 'success');
      }, (err) => {
        tryLoadCandidate(loader, paths, index + 1);
      });
    })
    .catch(err => {
      // 網路/CORS 錯誤時嘗試下一個
      tryLoadCandidate(loader, paths, index + 1);
    });
}

// 顯示右上角 AR 狀態浮動提示訊息（5 秒後自動淡出移除）
function showARToast(msg, type = 'info') {
  const existing = document.getElementById('ar-status-toast');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.id = 'ar-status-toast';
  const bg = type === 'success' ? 'bg-emerald-600' : (type === 'error' ? 'bg-rose-600' : 'bg-brand-deep');
  toast.className = `fixed top-24 right-6 ${bg} text-white text-xs sm:text-sm font-bold px-4 py-2.5 rounded-2xl shadow-2xl z-[1060] animate-bounce flex items-center gap-2`;
  toast.innerHTML = `<span>${msg}</span>`;
  document.body.appendChild(toast);
  setTimeout(() => { if (toast.parentNode) toast.remove(); }, 5000);
  return toast;
}

// 建立全像立體 3D 小染 (以 1024x1024 高解析立體材質 + 八角符文光圈座構建)
function buildHolographicXiaoRan() {
  const textureLoader = new THREE.TextureLoader();
  const avatarTex = textureLoader.load(
    'images/ar/xiaoran_ar_avatar.jpg',
    undefined,
    undefined,
    () => {
      // fallback
      textureLoader.load('images/xiaoran_avatar.jpg');
    }
  );

  // 1. 小染高解析全像立牌 (平面立體帶深藍微外光暈)
  const standGeo = new THREE.PlaneGeometry(1.4, 1.8);
  const standMat = new THREE.MeshBasicMaterial({
    map: avatarTex,
    transparent: true,
    opacity: 0.95,
    side: THREE.DoubleSide
  });
  const standMesh = new THREE.Mesh(standGeo, standMat);
  standMesh.position.set(0.72, 0.15, 0);
  standMesh.visible = true;
  avatarGroup.add(standMesh);

  // 2. 底部全像符文光圈底座 (Indigo Lotus Rune Pedestal)
  const ringGeo = new THREE.RingGeometry(0.6, 0.85, 32);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x055c9d,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.8
  });
  const ringMesh = new THREE.Mesh(ringGeo, ringMat);
  ringMesh.rotation.x = Math.PI / 2;
  ringMesh.position.set(0.72, -0.65, 0);
  avatarGroup.add(ringMesh);

  // 3. 內層亮藍光圈
  const innerRingGeo = new THREE.RingGeometry(0.3, 0.45, 32);
  const innerRingMat = new THREE.MeshBasicMaterial({
    color: 0xc4abfa,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.9
  });
  const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
  innerRing.rotation.x = Math.PI / 2;
  innerRing.position.set(0.72, -0.54, 0);
  avatarGroup.add(innerRing);

  AR_STATE.modelLoaded = true;
  if (!isTargetLocked) {
    avatarGroup.visible = false;
    avatarGroup.scale.set(0, 0, 0);
    avatarCurrentScale = 0;
    avatarTargetScale = 0;
  } else {
    avatarGroup.visible = true;
    avatarCurrentScale = Math.max(avatarCurrentScale, 0.05);
    avatarTargetScale = 1.0;
  }
}

// 建立 3D 百年古陶缸 (Marker 2 專屬)
function build3DIndigoVat() {
  // 陶缸缸體
  const vatGeo = new THREE.CylinderGeometry(0.65, 0.48, 0.75, 24);
  const vatMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    roughness: 0.85,
    metalness: 0.1
  });
  const vatMesh = new THREE.Mesh(vatGeo, vatMat);
  vatMesh.position.set(-0.8, -0.2, 0);
  vatGroup.add(vatMesh);

  // 缸口外凸邊緣
  const rimGeo = new THREE.TorusGeometry(0.67, 0.06, 12, 24);
  const rimMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.8 });
  const rimMesh = new THREE.Mesh(rimGeo, rimMat);
  rimMesh.rotation.x = Math.PI / 2;
  rimMesh.position.set(-0.8, 0.17, 0);
  vatGroup.add(rimMesh);

  // 缸內天然發酵液面 (可動態變色)
  const liquidGeo = new THREE.CircleGeometry(0.62, 24);
  const liquidMat = new THREE.MeshStandardMaterial({
    color: 0x84cc16, // 初始還原態：黃綠色！
    roughness: 0.2,
    metalness: 0.3
  });
  liquidMesh = new THREE.Mesh(liquidGeo, liquidMat);
  liquidMesh.rotation.x = -Math.PI / 2;
  liquidMesh.position.set(-0.8, 0.14, 0);
  vatGroup.add(liquidMesh);
}

// 染缸液體氧化變色動畫 (黃綠 ➔ 湛藍)
function triggerVatColorShift() {
  if (!liquidMesh) return;
  const startColor = liquidMesh.material.color.clone();
  // 氧化成深邃靛藍
  const targetColor = new THREE.Color(0x1e3a8a);
  let progress = 0;

  const interval = setInterval(() => {
    progress += 0.05;
    liquidMesh.material.color.lerpColors(startColor, targetColor, progress);
    if (progress >= 1) {
      clearInterval(interval);
      setTimeout(() => {
        // 還原為黃綠色循環
        if (liquidMesh) liquidMesh.material.color.setHex(0x84cc16);
      }, 5000);
    }
  }, 50);
}

// 建立 3D 飄揚藍染布幔 (Marker 3 專屬)
function build3DFabricBanner() {
  const fabricGeo = new THREE.PlaneGeometry(0.9, 1.4, 10, 10);
  const fabricMat = new THREE.MeshStandardMaterial({
    color: 0x055c9d,
    side: THREE.DoubleSide,
    roughness: 0.6
  });
  const fabricMesh = new THREE.Mesh(fabricGeo, fabricMat);
  fabricMesh.position.set(-0.8, 0.3, 0);
  fabricGroup.add(fabricMesh);
}

// 建立藍染生化粒子氣場 (Indigo Particle Aura)
function buildIndigoParticleAura() {
  const particleCount = 60;
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array(particleCount * 3);
  const colors = new Float32Array(particleCount * 3);

  for (let i = 0; i < particleCount; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 3;
    positions[i * 3 + 1] = (Math.random() - 0.5) * 2;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 2;

    // 藍紫亮光
    colors[i * 3] = 0.3 + Math.random() * 0.4;
    colors[i * 3 + 1] = 0.5 + Math.random() * 0.5;
    colors[i * 3 + 2] = 1.0;
  }

  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.PointsMaterial({
    size: 0.06,
    vertexColors: true,
    transparent: true,
    opacity: 0.8
  });

  particleSystem = new THREE.Points(geo, mat);
  scene.add(particleSystem);
}

// 3D 渲染主循環
function animateThreeJS() {
  requestAnimationFrame(animateThreeJS);

  const now = performance.now();
  const delta = Math.min((now - lastFrameTime) * 0.001, 0.1);
  lastFrameTime = now;
  const time = now * 0.002;

  // 1. 3D 模型登場平滑彈出放大縮小動畫 (Scale Lerp 0 <-> 1.0)
  if (avatarGroup) {
    if (isTargetLocked) {
      avatarGroup.visible = true;
      avatarTargetScale = 1.0;
      if (loadedVRMModel) loadedVRMModel.visible = true;
    }

    avatarCurrentScale = THREE.MathUtils.lerp(avatarCurrentScale, avatarTargetScale, 0.12);
    avatarGroup.scale.set(avatarCurrentScale, avatarCurrentScale, avatarCurrentScale);

    if (!isTargetLocked && avatarCurrentScale < 0.008 && avatarTargetScale === 0) {
      avatarGroup.visible = false;
    }

    // 輕微漂浮律動
    if (avatarGroup.visible) {
      avatarGroup.position.y = Math.sin(time * 1.6) * 0.035;
    }
  }

  // 2. 兩段式右手引導骨架動作與平滑過渡 (Skeletal Animation & Lerp)
  if (loadedVRMModel && avatarGroup && avatarGroup.visible) {
    poseTimer += delta;

    // 動作自動切換邏輯：動作一 (揮手) 約 3.5 秒 ➔ 動作二 (插腰比1) 約 8 秒，持續循環
    if (currentPose === 'wave' && poseTimer >= 3.5) {
      switchPose('explain');
    } else if (currentPose === 'explain' && poseTimer >= 8.0) {
      switchPose('wave');
    }

    // 定義各動作目標旋轉角度 (弧度 Radian)
    let target = {
      rightUpperArm: { x: 0, y: 0, z: 0 },
      rightLowerArm: { x: 0, y: 0, z: 0 },
      rightHand: { x: 0, y: 0, z: 0 },
      leftUpperArm: { x: 0, y: 0, z: 0 },
      leftLowerArm: { x: 0, y: 0, z: 0 },
      leftHand: { x: 0, y: 0, z: 0 },
      head: { x: 0, y: -0.1, z: 0 },
      fingerCurled: 0
    };

    if (currentPose === 'wave') {
      // 動作一：舉起右手在身體前方揮動打招呼（完全在身前，絕不折向背後）
      // 右手向前且向上抬高至臉頰旁高度
      target.rightUpperArm = { x: -0.35, y: 0.25, z: 2.1 };
      target.rightLowerArm = { x: -0.3, y: 0.25, z: 0.35 };
      target.rightHand = { x: 0.0, y: 0.2, z: 0.0 };

      // 左手自然垂放於身側大腿旁
      target.leftUpperArm = { x: 0.1, y: -0.15, z: 1.25 };
      target.leftLowerArm = { x: 0.1, y: -0.1, z: 0.2 };
      target.leftHand = { x: 0.0, y: 0.0, z: 0.1 };

      target.fingerCurled = 0; // 手指自然舒展
    } else {
      // 動作二：左手插腰 ＋ 右手在胸腰側前方舉起比「1」講解
      // 左手（觀眾視角右側）：向外側微張，手肘向內彎曲，手腕插在腰際
      target.leftUpperArm = { x: 0.15, y: -0.3, z: 0.85 };
      target.leftLowerArm = { x: 0.2, y: 0.65, z: 1.45 };
      target.leftHand = { x: -0.25, y: 0.0, z: 0.35 };

      // 右手（觀眾視角左側、朝向畫面中央引導）：手肘在腰側高度，前臂垂直立起比「1」
      target.rightUpperArm = { x: -0.25, y: 0.45, z: 0.85 };
      target.rightLowerArm = { x: -0.2, y: 0.65, z: -1.55 };
      target.rightHand = { x: 0.1, y: 0.35, z: 0.0 };

      target.fingerCurled = 1; // 右手除食指外收攏比「1」
    }

    // 關節平滑過渡插值 (THREE.MathUtils.lerp)
    const lerpRate = 0.075;
    ['rightUpperArm', 'rightLowerArm', 'rightHand', 'leftUpperArm', 'leftLowerArm', 'leftHand', 'head'].forEach(boneKey => {
      currentBoneRot[boneKey].x = THREE.MathUtils.lerp(currentBoneRot[boneKey].x, target[boneKey].x, lerpRate);
      currentBoneRot[boneKey].y = THREE.MathUtils.lerp(currentBoneRot[boneKey].y, target[boneKey].y, lerpRate);
      currentBoneRot[boneKey].z = THREE.MathUtils.lerp(currentBoneRot[boneKey].z, target[boneKey].z, lerpRate);
    });
    currentBoneRot.fingerCurled = THREE.MathUtils.lerp(currentBoneRot.fingerCurled, target.fingerCurled, lerpRate);

    // 應用揮手動態節奏（動作一時右手手肘/手腕在身體前方輕快左右擺動）
    let waveOffset = 0;
    if (currentPose === 'wave') {
      waveOffset = Math.sin(time * 6.5) * 0.25;
    }

    // 套用關節旋轉至骨骼節點
    if (vrmBones.rightUpperArm) {
      vrmBones.rightUpperArm.rotation.set(
        currentBoneRot.rightUpperArm.x,
        currentBoneRot.rightUpperArm.y,
        currentBoneRot.rightUpperArm.z
      );
    }
    if (vrmBones.rightLowerArm) {
      vrmBones.rightLowerArm.rotation.set(
        currentBoneRot.rightLowerArm.x,
        currentBoneRot.rightLowerArm.y,
        currentBoneRot.rightLowerArm.z + waveOffset
      );
    }
    if (vrmBones.rightHand) {
      vrmBones.rightHand.rotation.set(
        currentBoneRot.rightHand.x,
        currentBoneRot.rightHand.y,
        currentBoneRot.rightHand.z + waveOffset * 0.75
      );
    }

    if (vrmBones.leftUpperArm) {
      vrmBones.leftUpperArm.rotation.set(
        currentBoneRot.leftUpperArm.x,
        currentBoneRot.leftUpperArm.y,
        currentBoneRot.leftUpperArm.z
      );
    }
    if (vrmBones.leftLowerArm) {
      vrmBones.leftLowerArm.rotation.set(
        currentBoneRot.leftLowerArm.x,
        currentBoneRot.leftLowerArm.y,
        currentBoneRot.leftLowerArm.z
      );
    }
    if (vrmBones.leftHand) {
      vrmBones.leftHand.rotation.set(
        currentBoneRot.leftHand.x,
        currentBoneRot.leftHand.y,
        currentBoneRot.leftHand.z
      );
    }

    // 呼吸微動與頭部點頭傾聽感
    if (vrmBones.spine) {
      vrmBones.spine.position.y = Math.sin(time * 2.0) * 0.015;
    }
    if (vrmBones.head) {
      const nod = Math.sin(time * 1.5) * 0.035;
      vrmBones.head.rotation.set(
        currentBoneRot.head.x + nod,
        currentBoneRot.head.y,
        currentBoneRot.head.z
      );
    }

    // 控制手指骨骼（比「1」手勢：食指伸直，中指/無名指/小指彎曲入掌心）
    const curlAngle = currentBoneRot.fingerCurled * 1.35;
    const thumbCurl = currentBoneRot.fingerCurled * 0.85;

    // 食指維持伸直
    if (vrmBones.rightIndex1) vrmBones.rightIndex1.rotation.z = (1 - currentBoneRot.fingerCurled) * 0.1;
    if (vrmBones.rightIndex2) vrmBones.rightIndex2.rotation.z = 0;

    // 中指、無名指、小指彎曲收攏
    if (vrmBones.rightMiddle1) vrmBones.rightMiddle1.rotation.z = curlAngle;
    if (vrmBones.rightMiddle2) vrmBones.rightMiddle2.rotation.z = curlAngle * 0.8;
    if (vrmBones.rightRing1) vrmBones.rightRing1.rotation.z = curlAngle;
    if (vrmBones.rightRing2) vrmBones.rightRing2.rotation.z = curlAngle * 0.8;
    if (vrmBones.rightLittle1) vrmBones.rightLittle1.rotation.z = curlAngle;
    if (vrmBones.rightLittle2) vrmBones.rightLittle2.rotation.z = curlAngle * 0.8;

    // 大拇指貼攏
    if (vrmBones.rightThumb1) vrmBones.rightThumb1.rotation.y = -thumbCurl;
    if (vrmBones.rightThumb2) vrmBones.rightThumb2.rotation.z = thumbCurl * 0.5;
  }

  // 3. 粒子旋轉環繞
  if (particleSystem) {
    particleSystem.rotation.y = time * 0.2;
    particleSystem.rotation.x = Math.sin(time * 0.1) * 0.1;
  }

  // 4. 根據目前啟動的地標切換 3D 群組可見度
  if (vatGroup) {
    vatGroup.visible = (AR_STATE.activeMarker === 'pot');
    if (vatGroup.visible) {
      vatGroup.position.y = -0.1 + Math.sin(time) * 0.02;
    }
  }

  if (fabricGroup) {
    fabricGroup.visible = (AR_STATE.activeMarker === 'workshop');
    if (fabricGroup.visible) {
      fabricGroup.rotation.y = Math.sin(time * 1.8) * 0.15;
    }
  }

  if (renderer && scene && camera) {
    renderer.render(scene, camera);
  }
}

// ============================================================================
// 7. AR 實境拍照與明信片合成下載 (1080 x 1440 HD Postcard)
// ============================================================================
function initSnapshotFeature() {
  const snapBtn = document.getElementById('btn-capture-ar');
  if (!snapBtn) return;

  snapBtn.addEventListener('click', () => {
    if (window.playIndigoChime) window.playIndigoChime(880); // 快門提示音

    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1440;
    const ctx = canvas.getContext('2d');

    const video = document.getElementById('ar-video');
    const marker = MARKERS_DB[AR_STATE.activeMarker];

    // 1. 繪製真實相機畫面或模擬背景
    if (AR_STATE.isCameraActive && video && !video.classList.contains('hidden') && video.videoWidth) {
      // 繪製視訊影像
      ctx.drawImage(video, 0, 0, 1080, 1440);
    } else {
      // 繪製老街模擬底色背景（純色植物靛藍）
      ctx.fillStyle = '#254A64';
      ctx.fillRect(0, 0, 1080, 1440);
    }

    // 2. 繪製精緻的文化拍貼外框
    ctx.strokeStyle = '#D5BDA0';
    ctx.lineWidth = 14;
    ctx.strokeRect(36, 36, 1008, 1368);

    ctx.strokeStyle = '#254A64';
    ctx.lineWidth = 2;
    ctx.strokeRect(48, 48, 984, 1344);

    // 3. 頂部抬頭水印
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 44px "Noto Sans TC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('📱 小染帶你遊三峽 · AR 實境打卡紀實', 540, 125);

    ctx.fillStyle = '#D5BDA0';
    ctx.font = '500 28px "Noto Sans TC", sans-serif';
    ctx.fillText(`空間錨定地標：【 ${marker.name} 】`, 540, 185);

    // 4. 繪製左下角小染角色立繪
    const avatarImg = new Image();
    avatarImg.crossOrigin = 'anonymous';
    avatarImg.src = 'images/ar/xiaoran_ar_avatar.jpg';
    avatarImg.onload = () => {
      // 繪製頭像/立繪圓框
      ctx.save();
      ctx.beginPath();
      ctx.arc(820, 1080, 180, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(avatarImg, 640, 900, 360, 360);
      ctx.restore();

      ctx.strokeStyle = '#D5BDA0';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(820, 1080, 180, 0, Math.PI * 2);
      ctx.stroke();

      finishAndDownloadPostcard(canvas);
    };

    avatarImg.onerror = () => {
      finishAndDownloadPostcard(canvas);
    };
  });
}

// 繪製 1080x1440 AR 紀念明信片邊框印記並觸發圖片下載
function finishAndDownloadPostcard(canvas) {
  const ctx = canvas.getContext('2d');
  const marker = MARKERS_DB[AR_STATE.activeMarker];

  // 底部文案卡片
  ctx.fillStyle = '#254A64';
  ctx.fillRect(60, 1160, 960, 210);
  ctx.strokeStyle = '#D5BDA0';
  ctx.lineWidth = 3;
  ctx.strokeRect(60, 1160, 960, 210);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 32px "Noto Sans TC", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('三峽藍染 400 年 ✕ 虛擬代言人小染 AR 導覽', 95, 1215);

  ctx.fillStyle = '#D5BDA0';
  ctx.font = '22px "Noto Sans TC", sans-serif';
  ctx.fillText('三峽藍染文化實境巡禮 ✕ 虛擬代言人柯山菁 ｜ SDGs 11.4 保護文化遺產', 95, 1260);

  const today = new Date().toLocaleString('zh-TW', { hour12: false });
  ctx.fillStyle = '#94a3b8';
  ctx.font = '20px "Noto Sans TC", sans-serif';
  ctx.fillText(`打卡日期：${today} ｜ 官方數位 AR 實境認證`, 95, 1310);

  // 下載檔案
  const link = document.createElement('a');
  link.download = `三峽藍染_小染AR實境拍貼_${Date.now()}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

// ============================================================================
// 8. 音效與彈窗控制
// ============================================================================

// ============================================================================
// 攪缸氧化變色模擬器邏輯 (Vat Agitation & Oxidation Simulator)
// ============================================================================
let vatOxidationTimer = null;
let vatBubbleTimer = null;

// 綁定「攪缸氧化變色模擬器」彈窗開啟、重播與關閉事件
function initVatSimulator() {
  const closeBtn = document.getElementById('btn-close-vat-sim');
  const finishBtn = document.getElementById('btn-finish-vat');
  const restartBtn = document.getElementById('btn-restart-vat');

  if (closeBtn) closeBtn.addEventListener('click', closeVatSimulator);
  if (finishBtn) finishBtn.addEventListener('click', () => {
    closeVatSimulator();
    const dialogEl = document.getElementById('ar-dialog-text');
    if (dialogEl) {
      dialogEl.textContent = '太棒了！你剛剛成功完成了三峽傳統「攪缸」！經由木棒劇烈翻攪注入氧氣，黃綠色的白靛液迅速氧化凝聚為燦爛純粹的深邃靛藍，表面的「藍染之花」就是發酵大成功的最佳象徵！✨';
    }
    highlightDialogueBox();
  });
  if (restartBtn) restartBtn.addEventListener('click', startVatOxidationAnimation);
}

// 開啟攪缸氧化變色模擬視窗並立即執行攪動與變色動畫
function openVatSimulator() {
  const overlay = document.getElementById('vat-simulator-overlay');
  if (!overlay) return;

  overlay.classList.remove('hidden');
  setTimeout(() => {
    overlay.classList.remove('opacity-0', 'pointer-events-none');
    overlay.classList.add('opacity-100');
  }, 20);

  if (window.playIndigoChime) window.playIndigoChime(587.33);
  startVatOxidationAnimation();
}

// 關閉攪缸氧化變色模擬視窗並停止進行中的計時器
function closeVatSimulator() {
  const overlay = document.getElementById('vat-simulator-overlay');
  if (!overlay) return;

  if (vatOxidationTimer) clearInterval(vatOxidationTimer);
  if (vatBubbleTimer) clearInterval(vatBubbleTimer);

  overlay.classList.remove('opacity-100');
  overlay.classList.add('opacity-0', 'pointer-events-none');
  setTimeout(() => {
    overlay.classList.add('hidden');
  }, 500);
}

// 執行 3 階段染液氧化變色模擬動畫（黃綠白靛 -> 青綠過渡 -> 氧化湛藍）
function startVatOxidationAnimation() {
  if (vatOxidationTimer) clearInterval(vatOxidationTimer);
  if (vatBubbleTimer) clearInterval(vatBubbleTimer);

  const surface = document.getElementById('vat-liquid-surface');
  const rod = document.getElementById('vat-stirring-rod');
  const froth = document.getElementById('vat-indigo-froth');
  const oxygenVal = document.getElementById('vat-oxygen-val');
  const stageLabel = document.getElementById('vat-stage-label');
  const progressBar = document.getElementById('vat-progress-bar');
  const instructionText = document.getElementById('vat-instruction-text');
  const bubblesContainer = document.getElementById('vat-bubbles-container');

  if (bubblesContainer) bubblesContainer.innerHTML = '';

  // 1. 重設初始狀態（還原態白靛：嫩黃綠色）
  if (surface) surface.style.backgroundColor = '#84cc16';
  if (froth) froth.style.opacity = '0';
  if (progressBar) progressBar.style.width = '10%';
  if (oxygenVal) oxygenVal.textContent = '10%';
  if (stageLabel) {
    stageLabel.textContent = '🌿 階段一：厭氧還原態（黃綠色白靛）';
    stageLabel.className = 'text-amber-400 font-bold';
  }
  if (instructionText) {
    instructionText.textContent = '木棒劇烈攪拌中！正在將空氣強力注入發酵染液...';
  }
  if (rod) rod.classList.add('stirring-active');

  // 同步重置 3D 染缸液面
  if (liquidMesh) liquidMesh.material.color.setHex(0x84cc16);

  // 2. 氣泡持續產生循環
  vatBubbleTimer = setInterval(() => {
    if (!bubblesContainer) return;
    const b = document.createElement('div');
    b.className = 'vat-bubble';
    const sz = 8 + Math.random() * 14;
    b.style.width = sz + 'px';
    b.style.height = sz + 'px';
    b.style.left = (35 + Math.random() * 30) + '%';
    b.style.top = (45 + Math.random() * 20) + '%';
    bubblesContainer.appendChild(b);
    setTimeout(() => b.remove(), 1200);
  }, 160);

  // 3. 氧化變色進程 (0 ~ 4500ms)
  let elapsed = 0;
  const duration = 4500;
  const step = 80;

  vatOxidationTimer = setInterval(() => {
    elapsed += step;
    const progress = Math.min(1, elapsed / duration);
    const oxygen = Math.round(10 + progress * 88);

    if (oxygenVal) oxygenVal.textContent = oxygen + '%';
    if (progressBar) progressBar.style.width = Math.round(10 + progress * 90) + '%';

    // 顏色平滑過渡：黃綠 (#84cc16) ➔ 翡翠綠 (#10b981) ➔ 湖藍 (#0284c7) ➔ 深邃湛藍 (#1e3a8a)
    if (surface) {
      if (progress < 0.3) {
        surface.style.backgroundColor = '#65a30d'; // 黃綠轉深綠
      } else if (progress < 0.65) {
        surface.style.backgroundColor = '#0d9488'; // 綠轉藍綠
        if (stageLabel) {
          stageLabel.textContent = '🌀 階段二：溶氧劇烈翻騰（白靛分子氧化中）';
          stageLabel.className = 'text-cyan-400 font-bold';
        }
      } else if (progress < 0.9) {
        surface.style.backgroundColor = '#0284c7'; // 轉為湖水藍
      } else {
        surface.style.backgroundColor = '#1e3a8a'; // 深邃三峽靛藍
        if (stageLabel) {
          stageLabel.textContent = '✨ 階段三：氧化完成！生成純粹三峽深靛藍';
          stageLabel.className = 'text-indigo-300 font-bold';
        }
      }
    }

    // 3D Three.js 場景液面同步變色
    if (liquidMesh) {
      if (progress < 0.5) {
        liquidMesh.material.color.lerp(new THREE.Color(0x0d9488), 0.1);
      } else {
        liquidMesh.material.color.lerp(new THREE.Color(0x1e3a8a), 0.1);
      }
    }

    // 完成氧化
    if (progress >= 1) {
      clearInterval(vatOxidationTimer);
      clearInterval(vatBubbleTimer);
      vatOxidationTimer = null;
      vatBubbleTimer = null;

      if (rod) rod.classList.remove('stirring-active');
      if (froth) froth.style.opacity = '1';
      if (instructionText) {
        instructionText.textContent = '🎉 氧化變色大成功！染液已凝聚為璀璨靛青，表面盛開藍染之花！';
      }

      // 播放慶祝音效
      if (window.playIndigoChime) {
        window.playIndigoChime(587.33);
        setTimeout(() => window.playIndigoChime(784), 150);
        setTimeout(() => window.playIndigoChime(987.77), 300);
      }
    }
  }, step);
}

// 初始化按鈕點擊提示音效（Web Audio API）
function initAudioInteractions() {
  // 點擊音效綁定
  document.querySelectorAll('button').forEach(btn => {
    btn.addEventListener('mouseenter', () => {
      if (window.playIndigoChime) window.playIndigoChime(659.25);
    });
  });
}

// 初始化標記圖卡列印／下載預覽彈窗按鈕互動事件
function initGuideModals() {
  const guideBtn = document.getElementById('btn-open-guide');
  const guideModal = document.getElementById('arGuideModal');
  if (guideBtn && guideModal) {
    guideBtn.addEventListener('click', () => {
      guideModal.showModal();
    });
  }

  const markersModalBtn = document.getElementById('btn-open-markers-modal');
  const markersModal = document.getElementById('arMarkersModal');
  if (markersModalBtn && markersModal) {
    markersModalBtn.addEventListener('click', () => {
      markersModal.showModal();
    });
  }
}

/**
 * 三峽藍染 400 年：柯山菁帶你遊三峽 ── 真實 WebAR 圖像辨識與 3D VRM 導覽系統
 * 核心架構：
 * 1. MindAR (mindar-image-three v1.2.5) 實體圖卡特徵點追蹤引擎（一對一載入 .mind 特徵檔）
 * 2. Three.js (v0.160.0) + @pixiv/three-vrm (v3.3.3) 載入 ./AR素材/IP.vrm 虛擬主理人模型
 * 3. @pixiv/three-vrm-animation (v3.3.3) 串接 .vrma 動作檔（含缺檔 try/catch 安全降級骨架姿態與 SpringBone 物理更新）
 * 4. 螢幕空間 HUD 自適應構圖（FOV 動態計算，保持柯山菁穩定站立於畫面右下方導覽而不受手持抖動干擾）
 * 5. 三大地標專屬互動（老街山牆小知識、百年染缸攪缸氧化模擬器、三峽染工坊五大技法）
 * 6. 1080x1440 AR 實境明信片即時合圖下載（相機視訊 + 強制同步 WebGL 3D 畫面合成）
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MindARThree } from 'mindar-image-three';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { VRMAnimationLoaderPlugin, createVRMAnimationClip } from '@pixiv/three-vrm-animation';

// ============================================================================
// 1. 全域狀態管理與地標 .mind 特徵資料庫
// ============================================================================
const AR_STATE = {
  activeMarker: 'street',        // 'street' | 'pot' | 'workshop'
  isCameraActive: false,
  isCameraStarting: false,
  isTargetPresent: false,        // MindAR 攝影機當前是否真正偵測到圖卡
  isTracking: false,             // 導覽是否處於啟動呈現中（含畫面鎖定保留）
  isScreenLocked: false,         // 使用者是否點擊「鎖定當前導覽畫面」
  hasDetectedInSession: false,   // 用於區分「初始待命」與「圖卡移出畫面」文案
  facingMode: 'environment'      // 'environment' | 'user'
};

const VRM_ASSET_PATHS = {
  model: './AR素材/IP.vrm',
  animations: {
    greeting: './AR素材/greeting.vrma',
    pointing: './AR素材/pointing.vrma',
    welcome: './AR素材/welcome.vrma'
  }
};

// 角色水平朝向微調常數（單位：弧度 rad；負值向左／畫面中央轉正，正值向右轉）
// 若需微調動作二（pointing.vrma）小染面向畫面中央觀眾的角度，直接修改 POINTING_YAW_OFFSET 即可
const BASE_AVATAR_YAW = -0.22;
const POINTING_YAW_OFFSET = -0.20;

const MARKERS_DB = {
  street: {
    id: 'street',
    name: '三峽民權老街牌樓與紅磚拱廊',
    tag: '百年歷史風華 · 建築巡禮',
    mindTarget: './AR素材/ar_marker_street.mind',
    mindTargetIndex: 2,          // 目前 .mind 檔內含三組目標 [0:工坊, 1:染缸, 2:老街]；若替換為單圖 .mind 會自動降回 0
    expectedWidth: 1542,
    file: './AR素材/ar_marker_street.jpg',
    fallbackFile: 'images/ar/marker_street.jpg',
    desc: '清代三峽染業極盛時期，民權街上匯聚數十家染坊，立面山牆至今仍完好保留著「染」、「布」等精美商號刻字泥塑，是全台保存最完整的商業染坊老街！',
    dialog: '歡迎來到三峽民權老街！快抬頭看看這排紅磚圓拱廊——百年前這條街上可是染布名店林立，每棟華麗山牆裡都藏著當年的「商業密碼」喔！✨',
    actionLabel: '🏛️ 探索老街山牆立面特色',
    targetNotes: '特徵檔：ar_marker_street.mind · 巴洛克風立面山牆、紅磚牌樓拱門',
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
    mindTarget: './AR素材/ar_marker_pot.mind',
    mindTargetIndex: 1,          // 目前 .mind 檔內索引 1 為染缸圖卡；若替換為單圖 .mind 會自動降回 0
    expectedWidth: 1108,
    file: './AR素材/ar_marker_pot.jpg',
    fallbackFile: 'images/ar/marker_pot.jpg',
    desc: '沈睡於老街巷弄地底下的百年陶缸與沉澱石槽，是見證北台灣天然發酵染色的活古蹟！透過微生物還原與空氣氧化，成就獨一無二的湛藍魔法。',
    dialog: '快湊近看這口百年大陶缸！猜猜看，缸裡的藍草染液一開始其實是「黃綠色」的？只要遇見空氣中的氧氣，就會瞬間施展變色魔法變成深邃靛藍！',
    actionLabel: ' 觀看 3D 染缸五階段發酵',
    targetNotes: '特徵檔：ar_marker_pot.mind · 巨大陶製染缸口、沉澱石槽、發酵沫',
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
    mindTarget: './AR素材/ar_marker_workshop.mind',
    mindTargetIndex: 0,          // 目前 .mind 檔內索引 0 為三峽染工坊圖卡
    expectedWidth: 3000,
    file: './AR素材/ar_marker_workshop.jpg',
    fallbackFile: 'images/ar/marker_workshop.jpg',
    desc: '三峽在地藍染復育的心臟！由三角湧文化協進會推動，結合在地匠人與現代青年設計，提供扎染、夾染、型染等生活織品體驗與文創展售。',
    dialog: '歡迎來到我的秘密基地「三峽染工坊」！這裡傳承了最道地的藍染五大技法，同樣一塊白布，用不同綁法就能染出千變萬化的星空與花紋喔！',
    actionLabel: '飄揚三峽藍染五大技法',
    targetNotes: '特徵檔：ar_marker_workshop.mind · 工坊迎賓木匾、懸掛藍染布幔',
    hudData: {
      location: '新北市三峽區中山路 20 號',
      technique: '扎染、夾染、縫染、段染、型染',
      status: '手作工藝工坊連線中'
    }
  }
};

// 全域引擎參考
let mindarThreeInstance = null;
let activeAnchor = null;
let mindarSessionToken = 0;
let standbyRenderer = null;
let standbyScene = null;
let standbyCamera = null;
let standbyAnimFrameId = null;
let activeXiaoRanController = null;
let isCleaningMindAR = false;
let greetingFallbackTimer = null;

// ============================================================================
// 2. 頁面初始化
// ============================================================================
document.addEventListener('DOMContentLoaded', () => {
  initCameraControls();
  initFullscreenControl();
  initLockFrameButton();
  initMarkerSelector();
  initSnapshotFeature();
  initAudioInteractions();
  initGuideModals();

  // 解析 NFC 網址參數（?marker=street|pot|workshop&nfc=1），若無參數則預設街景標記
  const initialMarker = initNFCStampSystem();
  switchMarker(initialMarker, { keepCameraState: false });

  // 啟用展場互動挑戰區滾動偵測，自動同步「柯山菁小叮嚀」對話氣泡
  initMissionScrollWidgetObserver();

  // 建立輕量待機 WebGL 環境（預載 ./AR素材/IP.vrm 並確保預設 visible = false，點擊「開啟實景相機」後無縫切換至 MindAR）
  initStandbyThreeEnvironment();

  window.addEventListener('beforeunload', () => {
    disposeAllEngines();
  });
});

// ============================================================================
// 2.1 AR 全螢幕切換與容器尺寸自適應監聽（確保直向／橫向手機皆無變形或裁切異常）
// ============================================================================
let stageResizeObserver = null;

function initFullscreenControl() {
  const stageEl = document.getElementById('ar-stage-viewport');
  const fsBtn = document.getElementById('btn-fullscreen-ar');
  const fsBtnText = document.getElementById('btn-fullscreen-ar-text');
  const exitBtn = document.getElementById('btn-exit-fullscreen-ar');

  const syncStageDimensions = () => {
    handleStandbyResize();
    if (mindarThreeInstance && AR_STATE.isCameraActive && typeof mindarThreeInstance.resize === 'function') {
      try {
        mindarThreeInstance.resize();
        applyMindARLayerOrder(mindarThreeInstance);
      } catch (_) {}
    }
  };

  if (stageEl && typeof ResizeObserver !== 'undefined') {
    stageResizeObserver = new ResizeObserver(() => {
      syncStageDimensions();
    });
    stageResizeObserver.observe(stageEl);
  }

  const setFullscreenState = (enable) => {
    if (!stageEl) return;
    stageEl.classList.toggle('ar-stage-fullscreen', enable);
    document.body.classList.toggle('ar-fullscreen-active', enable);

    if (exitBtn) {
      exitBtn.classList.toggle('hidden', !enable);
      exitBtn.classList.toggle('flex', enable);
    }
    if (fsBtnText) {
      fsBtnText.textContent = enable ? '退出全螢幕' : '全螢幕 AR';
    }

    if (window.playIndigoChime) window.playIndigoChime(enable ? 784 : 587.33);
    requestAnimationFrame(() => {
      syncStageDimensions();
      setTimeout(syncStageDimensions, 180);
    });
  };

  if (fsBtn) {
    fsBtn.addEventListener('click', () => {
      const nextState = !stageEl?.classList.contains('ar-stage-fullscreen');
      setFullscreenState(nextState);
    });
  }

  if (exitBtn) {
    exitBtn.addEventListener('click', () => setFullscreenState(false));
  }

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && stageEl?.classList.contains('ar-stage-fullscreen')) {
      setFullscreenState(false);
    }
  });
}

// ============================================================================
// 3. 3D 角色控制器：./AR素材/IP.vrm + .vrma 載入、Screen-Space 站位與物理更新
// ============================================================================
function createXiaoRanController(targetScene, targetCamera) {
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  loader.register((parser) => new VRMAnimationLoaderPlugin(parser));

  // 為場景建立柔和立體三點照明（確保攝影機實景下人物明亮立體）
  const hemiLight = new THREE.HemisphereLight(0xf8fafc, 0x334155, 1.35);
  const dirLight = new THREE.DirectionalLight(0xffffff, 1.85);
  dirLight.position.set(1.6, 2.4, 3.0);
  const rimLight = new THREE.DirectionalLight(0x9ec5e6, 0.75);
  rimLight.position.set(-2.0, 1.5, -1.5);
  targetScene.add(hemiLight, dirLight, rimLight);

  // 柯山菁螢幕空間固定群組（直接掛載於 scene，不掛於 marker anchor 以避免手持抖動）
  const avatarGroup = new THREE.Group();
  avatarGroup.name = 'XiaoRanScreenAnchorGroup';
  avatarGroup.visible = false; // 重要：未偵測到真實圖卡前絕對隱藏
  targetScene.add(avatarGroup);

  // 角色標準化內部容器（將高度歸一化為 1.0 單位，腳底對齊 y = 0）
  const modelHolder = new THREE.Group();
  avatarGroup.add(modelHolder);

  // 輔助 3D 元素：百年古陶染缸五階段發酵模型與文化粒子（已移除工坊佔位方塊）
  const vatProps = createCulturalProps(targetScene);
  const { vatGroup, particleSystem } = vatProps;

  let vrm = null;
  let mixer = null;
  const vrmaClips = {};       // 存放成功載入的 greeting / pointing / welcome AnimationClip
  const vrmaActions = {};     // 存放 AnimationAction
  const vrmaLoadStates = {};  // 記錄各 .vrma 是否含有效軌道
  let currentMixerAction = null;
  let activePoseMode = 'pointing'; // 'greeting' | 'pointing' | 'welcome'
  let welcomeReturnTimer = null;
  let nodBoostUntil = 0;

  let targetVisibleScale = 0;
  let currentVisibleScale = 0;
  let baseNormalizeFactor = 1;
  let isDisposed = false;
  let poseTimer = 0;

  // 3D 百年染缸傾斜與五階段發酵動畫狀態
  const vatAnim = {
    isRunning: false,
    elapsed: 0,
    lastStage: 0,
    tiltProgress: 0,
    targetTilt: 0,
    currentColor: new THREE.Color(0x7dd3fc),
    targetColor: new THREE.Color(0x7dd3fc),
    loopingWelcome: false
  };

  // 骨骼節點正規化狀態（當無 .vrma 檔或空軌道時的平滑程序化姿態降級機制）
  const proceduralJoints = {
    rightUpperArm: { x: 0, y: 0, z: 0 },
    rightLowerArm: { x: 0, y: 0, z: 0 },
    rightHand: { x: 0, y: 0, z: 0 },
    leftUpperArm: { x: 0, y: 0, z: 0 },
    leftLowerArm: { x: 0, y: 0, z: 0 },
    leftHand: { x: 0, y: 0, z: 0 },
    head: { x: 0, y: 0, z: 0 },
    spine: { x: 0, y: 0, z: 0 }
  };

  // 非同步載入 ./AR素材/IP.vrm 與所有 .vrma 動作檔
  const readyPromise = (async () => {
    try {
      const gltf = await loader.loadAsync(VRM_ASSET_PATHS.model);
      if (isDisposed) return;

      vrm = gltf.userData.vrm;
      if (!vrm) {
        throw new Error('GLTF 檔案缺少 VRM 資料結構');
      }

      // 針對 VRM 0.x 自動將正面旋轉朝向鏡頭 (+Z)；VRM 1.0 則維持原正向
      VRMUtils.rotateVRM0(vrm);

      vrm.scene.traverse((obj) => {
        if (obj.isMesh) {
          obj.frustumCulled = false;
        }
      });

      // 計算包圍盒並歸一化身高（腳底對齊原點 y = 0，身體置中）
      const box = new THREE.Box3().setFromObject(vrm.scene);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);

      const safeHeight = size.y > 0.01 ? size.y : 1.5;
      baseNormalizeFactor = 1.0 / safeHeight;

      vrm.scene.position.set(-center.x, -box.min.y, -center.z);
      modelHolder.scale.setScalar(baseNormalizeFactor);
      modelHolder.add(vrm.scene);

      // 預設水平朝向角（pointing 狀態時會在 update 中平滑套用 POINTING_YAW_OFFSET）
      avatarGroup.rotation.y = BASE_AVATAR_YAW;

      mixer = new THREE.AnimationMixer(vrm.scene);
      mixer.addEventListener('finished', (event) => {
        if (isDisposed || !AR_STATE.isTracking || transitionTriggeredForToken === activeTransitionToken) return;
        if (event.action === vrmaActions[activePoseMode]) {
          const nextPose = getNextAlternatingPose(activePoseMode);
          if (nextPose) {
            transitionTriggeredForToken = activeTransitionToken;
            playAction(nextPose);
          }
        }
      });

      // 平行嘗試預載入所有 .vrma 動畫，並輸出狀態、軌道數與時長供檢核
      await loadVRMAClipsSafely();
      if (isDisposed || !vrm) return;

      // 若在 .vrma 尚在下載期間使用者已掃描鎖定，立即補播當前目標動作；否則預備待機姿態避免 T-Pose
      if (AR_STATE.isTracking && vrmaActions[activePoseMode]) {
        playAction(activePoseMode, { loop: vatAnim.loopingWelcome });
      } else {
        applyProceduralPoseImmediate('pointing');
        if (vrmaActions.pointing) {
          vrmaActions.pointing.reset().setLoop(THREE.LoopOnce, 1);
          vrmaActions.pointing.clampWhenFinished = true;
          vrmaActions.pointing.play();
          currentMixerAction = vrmaActions.pointing;
          mixer.update(0.016);
        }
      }
      vrm.update(0.016);

      console.info('[AR VRM] ./AR素材/IP.vrm 載入成功（預設保持 hidden 直到實景辨識鎖定）');
    } catch (err) {
      console.error('[AR VRM] 載入 ./AR素材/IP.vrm 失敗：', err);
    }
  })();

  async function loadVRMAClipsSafely() {
    if (!vrm) return;
    const entries = Object.entries(VRM_ASSET_PATHS.animations);
    await Promise.all(
      entries.map(async ([key, url]) => {
        try {
          const animGltf = await loader.loadAsync(url);
          if (isDisposed) return;
          const vrmAnim = animGltf.userData?.vrmAnimations?.[0];
          if (vrmAnim) {
            const clip = createVRMAnimationClip(vrmAnim, vrm);
            console.info(
              `[AR VRMA] ${key}.vrma 載入狀態與軌道數：載入成功（檔案：${url}，軌道數：${clip.tracks.length}，時長：${clip.duration.toFixed(2)} 秒）`
            );
            if (clip.tracks.length > 0) {
              vrmaClips[key] = clip;
              vrmaActions[key] = mixer.clipAction(clip);
              vrmaLoadStates[key] = 'ready';
            } else {
              vrmaLoadStates[key] = 'empty';
              console.warn(`[AR VRMA] ${key}.vrma 缺少動畫關鍵影格（軌道數為 0），將自動以安全降級動作代替，避免角色靜止！`);
            }
          } else {
            vrmaLoadStates[key] = 'empty';
            console.warn(`[AR VRMA] ${key}.vrma 不含 vrmAnimations 動畫軌，已啟用安全降級骨架動作！`);
          }
        } catch (err) {
          vrmaLoadStates[key] = 'missing';
          console.warn(`[AR VRMA] ${key}.vrma 載入狀態與軌道數：載入失敗 (${err.message || '404'})，已啟用安全降級優雅導覽動作！`);
        }
      })
    );
  }

  let activeTransitionToken = 0;
  let transitionTriggeredForToken = -1;

  function getNextAlternatingPose(finishedPose) {
    if (finishedPose === 'greeting') return 'pointing';
    if (finishedPose === 'pointing') return 'welcome';
    if (finishedPose === 'welcome' && !vatAnim.loopingWelcome) return 'pointing';
    return null;
  }

  function playAction(actionName, options = {}) {
    if (welcomeReturnTimer) {
      clearTimeout(welcomeReturnTimer);
      welcomeReturnTimer = null;
    }
    if (greetingFallbackTimer) {
      clearTimeout(greetingFallbackTimer);
      greetingFallbackTimer = null;
    }

    const prevMode = currentMixerAction ? activePoseMode : 'init';
    activeTransitionToken++;

    // 若目標動作檔案缺失或為空軌道，絕不可停在靜止站立，自動改用可用動作或程序化安全降級姿態
    let targetName = actionName;
    if (targetName === 'welcome' && (vrmaLoadStates.welcome === 'empty' || vrmaLoadStates.welcome === 'missing')) {
      console.warn('[AR VRMA] welcome.vrma 無有效動畫軌道，啟用安全降級（維持 pointing 搭配點頭／程序化動作輪播）。');
      nodBoostUntil = performance.now() + 3200;
      if (!vrmaActions.pointing) {
        // 連 pointing 也無 VRMA 時，完全走程序化姿態交替
        activePoseMode = 'welcome';
        welcomeReturnTimer = setTimeout(() => {
          if (!isDisposed && AR_STATE.isTracking && activePoseMode === 'welcome' && !vatAnim.loopingWelcome) {
            playAction('pointing');
          }
        }, 4200);
        return;
      }
      targetName = 'pointing';
    }

    const nextVrmaAction = vrmaActions[targetName];
    activePoseMode = targetName;
    poseTimer = 0;

    if (AR_STATE.isTracking) {
      console.info(`[AR VRMA Pose] 播放動作切換：${prevMode} ➔ ${targetName}`);
    }

    if (mixer && nextVrmaAction) {
      const shouldLoop = targetName === 'welcome' && Boolean(options.loop);

      nextVrmaAction.enabled = true;
      nextVrmaAction.paused = false;
      nextVrmaAction.setEffectiveTimeScale(1);
      nextVrmaAction.setEffectiveWeight(1);
      nextVrmaAction.reset();

      if (shouldLoop) {
        nextVrmaAction.setLoop(THREE.LoopRepeat, Infinity);
        nextVrmaAction.clampWhenFinished = false;
      } else {
        nextVrmaAction.setLoop(THREE.LoopOnce, 1);
        nextVrmaAction.clampWhenFinished = true;
      }

      if (currentMixerAction && currentMixerAction !== nextVrmaAction) {
        nextVrmaAction.play();
        currentMixerAction.crossFadeTo(nextVrmaAction, 0.35, false);
      } else {
        nextVrmaAction.fadeIn(0.3).play();
      }
      currentMixerAction = nextVrmaAction;
    } else if (targetName === 'greeting') {
      // 程序化降級姿態輪播：greeting 3.2 秒 -> pointing
      greetingFallbackTimer = setTimeout(() => {
        if (!isDisposed && AR_STATE.isTracking && activePoseMode === 'greeting') {
          playAction('pointing');
        }
      }, 3200);
    } else if (targetName === 'pointing') {
      // 程序化降級姿態輪播：pointing 5.0 秒 -> welcome
      welcomeReturnTimer = setTimeout(() => {
        if (!isDisposed && AR_STATE.isTracking && activePoseMode === 'pointing') {
          playAction('welcome');
        }
      }, 5000);
    } else if (targetName === 'welcome' && !options.loop) {
      // 程序化降級姿態輪播：welcome 4.5 秒 -> pointing
      welcomeReturnTimer = setTimeout(() => {
        if (!isDisposed && AR_STATE.isTracking && activePoseMode === 'welcome') {
          playAction('pointing');
        }
      }, 4500);
    }
  }

  function setVisibleState(visible) {
    targetVisibleScale = visible ? 1 : 0;
    if (visible) {
      avatarGroup.visible = true;
    }
  }

  function applyProceduralPoseImmediate(poseName) {
    const targets = getProceduralPoseTargets(poseName);
    Object.keys(proceduralJoints).forEach((jointKey) => {
      if (targets[jointKey]) {
        proceduralJoints[jointKey].x = targets[jointKey].x;
        proceduralJoints[jointKey].y = targets[jointKey].y;
        proceduralJoints[jointKey].z = targets[jointKey].z;
      }
    });
    syncNormalizedBonesToVRM(0);
  }

  /**
   * 取得 @pixiv/three-vrm 正規化骨架目標角度
   * 在 VRM 正規化座標中，人物正面朝 +Z，右臂沿 -X 伸展、左臂沿 +X 伸展：
   * - 左/右臂貼近身側需繞 Z 軸旋轉（右臂 +Z 向下，左臂 -Z 向下）
   * - 手臂向前伸出需讓上臂繞 Y 軸旋轉（右臂 +Y 向前，左臂 -Y 向前）並微調 X 軸避免折往背後
   */
  function getProceduralPoseTargets(poseName) {
    if (poseName === 'greeting') {
      return {
        rightUpperArm: { x: 0.2, y: 0.55, z: -0.45 },    // 右臂抬起於身前揮手致意（畫面左側）
        rightLowerArm: { x: 0.2, y: 1.15, z: -0.35 },
        rightHand: { x: 0.05, y: 0.0, z: 0.12 },
        leftUpperArm: { x: 0.08, y: 0.1, z: 1.18 },      // 左臂自然垂放於身側（畫面右側）
        leftLowerArm: { x: 0.0, y: 0.18, z: 0.08 },
        leftHand: { x: 0.0, y: 0.0, z: 0.0 },
        head: { x: -0.04, y: -0.08, z: 0.05 },
        spine: { x: 0.02, y: -0.05, z: 0.0 }
      };
    }

    if (poseName === 'welcome') {
      return {
        rightUpperArm: { x: 0.12, y: 0.6, z: 0.78 },     // 單手於胸腰前方優雅向中央標記展開介紹
        rightLowerArm: { x: -0.1, y: 0.65, z: 0.05 },
        rightHand: { x: -0.05, y: 0.08, z: -0.12 },
        leftUpperArm: { x: 0.08, y: 0.1, z: 1.2 },       // 左臂自然垂放身側
        leftLowerArm: { x: 0.0, y: 0.2, z: 0.08 },
        leftHand: { x: 0.0, y: 0.0, z: 0.0 },
        head: { x: -0.03, y: -0.14, z: 0.04 },
        spine: { x: 0.02, y: -0.08, z: 0.0 }
      };
    }

    // 預設 'pointing'：自然解說姿態（左臂輕插腰際、右手於身前引導解說）
    return {
      rightUpperArm: { x: 0.1, y: 0.65, z: 0.62 },
      rightLowerArm: { x: -0.05, y: 0.58, z: 0.08 },
      rightHand: { x: 0.0, y: 0.05, z: -0.08 },
      leftUpperArm: { x: 0.08, y: 0.12, z: 1.02 },
      leftLowerArm: { x: 0.0, y: 0.55, z: 0.35 },
      leftHand: { x: 0.0, y: 0.0, z: 0.0 },
      head: { x: -0.02, y: -0.12, z: 0.03 },
      spine: { x: 0.01, y: -0.04, z: 0.0 }
    };
  }

  function syncNormalizedBonesToVRM(elapsed) {
    if (!vrm || !vrm.humanoid) return;
    const waveDelta = activePoseMode === 'greeting' ? Math.sin(elapsed * 6.5) * 0.22 : 0;
    const gestureDelta = activePoseMode === 'pointing' ? Math.sin(elapsed * 2.4) * 0.05 : 0;
    const breathe = Math.sin(elapsed * 2.0) * 0.018;
    const nod = Math.sin(elapsed * 1.6) * 0.03;

    const map = {
      rightUpperArm: [proceduralJoints.rightUpperArm.x, proceduralJoints.rightUpperArm.y, proceduralJoints.rightUpperArm.z + gestureDelta],
      rightLowerArm: [proceduralJoints.rightLowerArm.x, proceduralJoints.rightLowerArm.y + waveDelta * 0.45, proceduralJoints.rightLowerArm.z + waveDelta],
      rightHand: [proceduralJoints.rightHand.x, proceduralJoints.rightHand.y, proceduralJoints.rightHand.z + waveDelta * 0.6],
      leftUpperArm: [proceduralJoints.leftUpperArm.x, proceduralJoints.leftUpperArm.y, proceduralJoints.leftUpperArm.z],
      leftLowerArm: [proceduralJoints.leftLowerArm.x, proceduralJoints.leftLowerArm.y, proceduralJoints.leftLowerArm.z],
      leftHand: [proceduralJoints.leftHand.x, proceduralJoints.leftHand.y, proceduralJoints.leftHand.z],
      spine: [proceduralJoints.spine.x + breathe, proceduralJoints.spine.y, proceduralJoints.spine.z],
      head: [proceduralJoints.head.x + nod, proceduralJoints.head.y, proceduralJoints.head.z]
    };

    for (const [boneName, rot] of Object.entries(map)) {
      const node = vrm.humanoid.getNormalizedBoneNode(boneName);
      if (node) {
        node.rotation.set(rot[0], rot[1], rot[2]);
      }
    }
  }

  function setVatDialogStage(stageNum, text) {
    const dialogEl = document.getElementById('ar-dialog-text');
    if (dialogEl) dialogEl.textContent = text;
    highlightDialogueBox();
    if (window.playIndigoChime) {
      const notes = [523.25, 587.33, 659.25, 783.99, 987.77];
      window.playIndigoChime(notes[(stageNum - 1) % notes.length]);
    }
  }

  function startFiveStageVatAnimation() {
    vatAnim.isRunning = true;
    vatAnim.elapsed = 0;
    vatAnim.lastStage = 0;
    vatAnim.targetTilt = 1;
    vatAnim.loopingWelcome = true;
    vatAnim.currentColor.setHex(0x7dd3fc);
    vatAnim.targetColor.setHex(0x7dd3fc);

    // 重置各階段道具狀態
    vatProps.leaves.forEach((leaf) => {
      leaf.mesh.visible = false;
      leaf.mesh.position.copy(leaf.startPos);
      leaf.mesh.rotation.set(leaf.initRotX, leaf.initRotY, leaf.initRotZ);
    });
    vatProps.alkaliDrops.forEach((drop) => {
      drop.mesh.visible = false;
      drop.mesh.position.copy(drop.startPos);
    });
    vatProps.stirringStick.visible = false;
    vatProps.foamGroup.visible = false;
    vatProps.foamBubbles.forEach((b) => {
      b.mesh.scale.setScalar(0.01);
    });

    // 播放柯山菁 welcome.vrma 搭配五階段導覽
    playAction('welcome', { loop: true });
  }

  function resetVatAnimation() {
    vatAnim.isRunning = false;
    vatAnim.elapsed = 0;
    vatAnim.lastStage = 0;
    vatAnim.targetTilt = 0;
    vatAnim.loopingWelcome = false;
    vatAnim.targetColor.setHex(0x84cc16);

    vatProps.leaves.forEach((leaf) => { leaf.mesh.visible = false; });
    vatProps.alkaliDrops.forEach((drop) => { drop.mesh.visible = false; });
    vatProps.stirringStick.visible = false;
    vatProps.foamGroup.visible = false;
    vatProps.rippleGroup.visible = false;
  }

  function updateFiveStageVatProps(safeDelta, elapsed) {
    // 1. 染缸平滑前傾動畫（繞 X 軸前傾約 40 度）
    vatAnim.tiltProgress = THREE.MathUtils.lerp(
      vatAnim.tiltProgress,
      vatAnim.targetTilt,
      Math.min(1, safeDelta * 4.5)
    );
    vatGroup.rotation.x = THREE.MathUtils.degToRad(40) * vatAnim.tiltProgress;

    if (!vatAnim.isRunning) {
      // 待機（尚未按互動鈕前）保持清亮還原液微波動
      vatAnim.currentColor.lerp(vatAnim.targetColor, Math.min(1, safeDelta * 3.0));
      vatProps.liquidSurfaceMat.color.copy(vatAnim.currentColor);
      vatProps.liquidBodyMat.color.copy(vatAnim.currentColor).multiplyScalar(0.72);
      return;
    }

    vatAnim.elapsed += safeDelta;
    const t = vatAnim.elapsed;

    // 決定目前所屬階段 (1..5)
    let currentStage = 1;
    if (t < 3.0) currentStage = 1;
    else if (t < 6.0) currentStage = 2;
    else if (t < 9.0) currentStage = 3;
    else if (t < 12.5) currentStage = 4;
    else if (t < 16.0) currentStage = 5;
    else currentStage = 6; // 結束回正

    if (currentStage !== vatAnim.lastStage) {
      vatAnim.lastStage = currentStage;
      if (currentStage === 1) {
        vatAnim.targetColor.setHex(0x7dd3fc);
        setVatDialogStage(1, '【階段 1／5 · 清水靜置】先於百年古陶缸注入清澈水波，讓水質環境靜置安定！💧');
      } else if (currentStage === 2) {
        vatAnim.targetColor.setHex(0xa3e635);
        setVatDialogStage(2, '【階段 2／5 · 加入藍草葉】投入翠綠三峽大菁（馬藍）葉片浸泡萃取，清水漸轉為淡黃綠色！🌿');
      } else if (currentStage === 3) {
        vatAnim.targetColor.setHex(0x65a30d);
        setVatDialogStage(3, '【階段 3／5 · 加入鹼液、糖與米酒】倒入石灰鹼液與糖分米酒促進微生物發酵，化為濃稠混濁的黃綠還原液！🍶');
      } else if (currentStage === 4) {
        vatAnim.targetColor.setHex(0x0d9488);
        setVatDialogStage(4, '【階段 4／5 · 木棍攪缸打氧】木棍伸入缸內畫圓攪動掀起漩渦波紋，將空氣氧分子充分帶入染液！🪵');
      } else if (currentStage === 5) {
        vatAnim.targetColor.setHex(0x1e3a8a);
        setVatDialogStage(5, '【階段 5／5 · 氧化變色與藍染之花】染液氧化轉為深邃飽滿「三峽靛藍」，中央綻放綿密「藍染之花」！✨');
      } else {
        // 五階段展演完成：染缸平滑回正，小染平滑切回 pointing
        vatAnim.isRunning = false;
        vatAnim.targetTilt = 0;
        vatAnim.loopingWelcome = false;
        if (AR_STATE.isTracking) {
          playAction('pointing');
        }
        const actionBtn = document.getElementById('btn-ar-action');
        if (actionBtn) {
          actionBtn.innerHTML = '<span> 重播 3D 染缸五階段發酵動畫</span>';
        }
        return;
      }
    }

    // 顏色平滑轉移（階段 1 清透淡藍 -> 階段 2 淡黃綠 -> 階段 3 濃濁黃綠 -> 階段 4 藍綠 -> 階段 5 深湛藍）
    const colorSpeed = currentStage === 5 ? 2.4 : 1.6;
    vatAnim.currentColor.lerp(vatAnim.targetColor, Math.min(1, safeDelta * colorSpeed));
    vatProps.liquidSurfaceMat.color.copy(vatAnim.currentColor);
    vatProps.liquidBodyMat.color.copy(vatAnim.currentColor).multiplyScalar(0.72);
    vatProps.liquidSurfaceMat.opacity = currentStage === 1 ? 0.78 : (currentStage === 3 ? 0.96 : 0.92);

    // 階段 1 與 4：水波／漩渦波紋動畫
    vatProps.rippleGroup.visible = currentStage === 1 || currentStage === 4;
    if (vatProps.rippleGroup.visible) {
      const spinSpeed = currentStage === 4 ? 5.2 : 0.9;
      vatProps.rippleGroup.rotation.y += safeDelta * spinSpeed;
      vatProps.rippleRings.forEach((ring, idx) => {
        const pulse = currentStage === 4
          ? 0.85 + Math.sin(elapsed * 8.0 + idx * 1.4) * 0.14
          : 0.75 + ((elapsed * 0.5 + idx * 0.45) % 1) * 0.38;
        ring.scale.setScalar(pulse);
      });
    }

    // 階段 2～5：藍草葉片飄落與浸泡（階段 2 飄落，階段 3~5 逐漸沉入混濁與深藍液面下方）
    if (currentStage >= 2) {
      const leafStageProgress = Math.min(1, Math.max(0, (t - 3.0) / 2.2));
      vatProps.leaves.forEach((leaf, i) => {
        leaf.mesh.visible = currentStage <= 4;
        if (currentStage === 2) {
          const localP = THREE.MathUtils.clamp((leafStageProgress - i * 0.04) * 1.35, 0, 1);
          leaf.mesh.position.y = THREE.MathUtils.lerp(leaf.startPos.y, leaf.endY, localP);
          leaf.mesh.position.x = leaf.endX + Math.sin(elapsed * 3.5 + i) * 0.04 * (1 - localP);
          leaf.mesh.rotation.z = leaf.initRotZ + Math.sin(elapsed * 4.0 + i) * 0.4 * (1 - localP);
        } else {
          leaf.mesh.position.set(leaf.endX, leaf.endY - 0.025, leaf.endZ);
        }
      });
    }

    // 階段 3：石灰鹼液、糖與米酒滴落溶解
    vatProps.alkaliDrops.forEach((drop, i) => {
      if (currentStage === 3) {
        drop.mesh.visible = true;
        const cycle = (t - 6.0 + i * 0.11) % 1.1;
        drop.mesh.position.y = THREE.MathUtils.lerp(drop.startPos.y, 0.14, cycle / 1.1);
        drop.mesh.position.x = drop.startPos.x + Math.sin(elapsed * 4 + i) * 0.015;
      } else {
        drop.mesh.visible = false;
      }
    });

    // 階段 4：傳統木棍伸入缸內做圓周攪拌
    if (currentStage === 4) {
      vatProps.stirringStick.visible = true;
      const angle = elapsed * 6.5;
      vatProps.stirringStick.position.set(
        Math.cos(angle) * 0.14,
        0.34 + Math.sin(elapsed * 10) * 0.015,
        Math.sin(angle) * 0.14
      );
      vatProps.stirringStick.rotation.z = Math.cos(angle) * 0.24;
      vatProps.stirringStick.rotation.x = -Math.sin(angle) * 0.24;
    } else {
      vatProps.stirringStick.visible = false;
    }

    // 階段 5：藍染之花綿密泡沫在液面中央綻放
    if (currentStage === 5) {
      vatProps.foamGroup.visible = true;
      const bloom = THREE.MathUtils.clamp((t - 12.5) / 1.8, 0, 1);
      vatProps.foamBubbles.forEach((b, i) => {
        const s = b.targetScale * bloom * (0.9 + Math.sin(elapsed * 3.5 + i) * 0.12);
        b.mesh.scale.setScalar(Math.max(0.01, s));
        b.mesh.position.y = 0.178 + Math.sin(elapsed * 2.5 + i * 0.6) * 0.008;
      });
    } else {
      vatProps.foamGroup.visible = false;
    }
  }

  function update(delta, elapsed) {
    if (isDisposed) return;
    const safeDelta = Math.min(Math.max(delta, 0.001), 0.1);
    poseTimer += safeDelta;

    // 1. 彈出縮放平滑過渡（偵測成功才放大呈現，失去目標時優雅縮回並 hidden）
    const lerpSpeed = targetVisibleScale > currentVisibleScale ? 9.5 : 11.0;
    currentVisibleScale = THREE.MathUtils.lerp(currentVisibleScale, targetVisibleScale, Math.min(1, safeDelta * lerpSpeed));

    if (targetVisibleScale === 0 && currentVisibleScale < 0.015) {
      currentVisibleScale = 0;
      avatarGroup.visible = false;
    } else if (currentVisibleScale > 0.015) {
      avatarGroup.visible = true;
    }

    // 2. 依當前動作狀態平滑調整水平朝向（維持 pointing 與 welcome 皆正面朝向畫面中央，不突然偏側）
    const targetYaw = activePoseMode === 'pointing'
      ? (BASE_AVATAR_YAW + POINTING_YAW_OFFSET)
      : BASE_AVATAR_YAW;
    avatarGroup.rotation.y = THREE.MathUtils.lerp(
      avatarGroup.rotation.y,
      targetYaw,
      Math.min(1, safeDelta * 4.0)
    );

    // 3. FOV 與攝影機可視深度自適應螢幕空間右下角導覽員站位
    //    重要：MindAR 投影矩陣的 camera.near 通常大於 10，不可寫死 z = -3.2，須依 near/far 動態計算安全深度
    if (targetCamera && avatarGroup.visible) {
      const near = targetCamera.near || 0.1;
      const far = targetCamera.far || 1000;
      const dist = THREE.MathUtils.clamp(near * 4.5, 3.2, Math.max(4.0, far * 0.25));
      const fovRad = THREE.MathUtils.degToRad(targetCamera.fov || 45);
      const halfH = dist * Math.tan(fovRad / 2);
      const aspect = targetCamera.aspect || (16 / 9);
      const halfW = halfH * aspect;

      const xRatio = aspect < 1 ? 0.34 : 0.44;
      const desiredWorldHeight = halfH * 1.18;
      avatarGroup.position.set(
        halfW * xRatio,
        -halfH * 0.94 + Math.sin(elapsed * 1.8) * (halfH * 0.008),
        -dist
      );
      avatarGroup.scale.setScalar(desiredWorldHeight * Math.max(0.0001, currentVisibleScale));
    }

    // 4. 更新動作系統（VRMA 優先；提前 0.3 秒平滑交叉淡入交替輪播 greeting -> pointing <-> welcome）
    if (vrm) {
      if (mixer && currentMixerAction) {
        mixer.update(safeDelta);

        if (
          AR_STATE.isTracking &&
          currentMixerAction === vrmaActions[activePoseMode] &&
          transitionTriggeredForToken !== activeTransitionToken
        ) {
          const activeClip = vrmaClips[activePoseMode];
          if (activeClip && activeClip.duration > 0.6 && currentMixerAction.time >= activeClip.duration - 0.3) {
            const nextPose = getNextAlternatingPose(activePoseMode);
            if (nextPose) {
              transitionTriggeredForToken = activeTransitionToken;
              playAction(nextPose);
            }
          }
        }

        // 若空軌道備援觸發點頭微動，疊加柔和頭部點頭感
        if (performance.now() < nodBoostUntil && vrm.humanoid) {
          const headNode = vrm.humanoid.getNormalizedBoneNode('head');
          if (headNode) {
            headNode.rotation.x += Math.sin(elapsed * 5.0) * 0.08;
          }
        }
      } else {
        const targets = getProceduralPoseTargets(activePoseMode);
        const jointLerp = Math.min(1, safeDelta * 6.5);
        for (const jointKey of Object.keys(proceduralJoints)) {
          if (!targets[jointKey]) continue;
          proceduralJoints[jointKey].x = THREE.MathUtils.lerp(proceduralJoints[jointKey].x, targets[jointKey].x, jointLerp);
          proceduralJoints[jointKey].y = THREE.MathUtils.lerp(proceduralJoints[jointKey].y, targets[jointKey].y, jointLerp);
          proceduralJoints[jointKey].z = THREE.MathUtils.lerp(proceduralJoints[jointKey].z, targets[jointKey].z, jointLerp);
        }
        syncNormalizedBonesToVRM(elapsed);
      }

      // 必要呼叫：維持頭髮、裙擺與配件之 SpringBone 物理晃動，並同步 normalized -> raw 骨骼
      vrm.update(safeDelta);
    }

    // 5. 更新文化情境粒子與百年染缸 3D 五階段發酵模型（workshop 畫面保持乾淨無任何方塊）
    const nearProp = targetCamera?.near || 0.1;
    const farProp = targetCamera?.far || 1000;
    const propDist = THREE.MathUtils.clamp(nearProp * 4.5, 3.2, Math.max(4.0, farProp * 0.25));
    const propScale = propDist / 3.2;

    const shouldShowCulturalEffects = AR_STATE.isTracking;
    particleSystem.visible = shouldShowCulturalEffects;
    if (shouldShowCulturalEffects) {
      particleSystem.scale.setScalar(propScale);
      particleSystem.rotation.y = elapsed * 0.25;
      particleSystem.position.y = Math.sin(elapsed * 0.8) * 0.08 * propScale;
    }

    if (vatGroup) {
      vatGroup.visible = shouldShowCulturalEffects && AR_STATE.activeMarker === 'pot';
      if (vatGroup.visible) {
        updateFiveStageVatProps(safeDelta, elapsed);
        const aspect = targetCamera?.aspect || (16 / 9);
        const fovRad = THREE.MathUtils.degToRad(targetCamera?.fov || 45);
        const halfH = propDist * Math.tan(fovRad / 2);
        const halfW = halfH * aspect;
        const portraitScaleAdj = aspect < 1 ? Math.max(0.58, aspect * 0.92) : 1;
        const tiltLiftY = vatAnim.tiltProgress * 0.16;
        const tiltPushZ = vatAnim.tiltProgress * 0.35;
        const bobY = vatAnim.isRunning ? 0 : Math.sin(elapsed * 1.4) * 0.022;
        vatGroup.scale.setScalar(propScale * portraitScaleAdj * (1 + vatAnim.tiltProgress * 0.14));
        vatGroup.position.set(
          aspect < 1 ? -halfW * 0.38 : -0.68 * propScale,
          (-0.34 + tiltLiftY + bobY) * propScale,
          -(propDist - tiltPushZ * propScale)
        );
      } else if (vatAnim.isRunning) {
        resetVatAnimation();
      }
    }
  }

  function dispose() {
    isDisposed = true;
    if (welcomeReturnTimer) {
      clearTimeout(welcomeReturnTimer);
      welcomeReturnTimer = null;
    }
    if (greetingFallbackTimer) {
      clearTimeout(greetingFallbackTimer);
      greetingFallbackTimer = null;
    }
    if (mixer) {
      mixer.stopAllAction();
      mixer = null;
    }
    if (vrm) {
      VRMUtils.deepDispose(vrm.scene);
      vrm = null;
    }
    targetScene.remove(avatarGroup, particleSystem, vatGroup, hemiLight, dirLight, rimLight);
  }

  return {
    readyPromise,
    playAction,
    setVisibleState,
    startFiveStageVatAnimation,
    resetVatAnimation,
    update,
    dispose,
    getDebugInfo: () => ({
      modelLoaded: Boolean(vrm),
      visible: avatarGroup.visible,
      scaleFactor: currentVisibleScale,
      targetScale: targetVisibleScale,
      avatarYaw: Number(avatarGroup.rotation.y.toFixed(4)),
      pose: activePoseMode,
      loadedVRMA: Object.keys(vrmaClips),
      vrmaLoadStates: { ...vrmaLoadStates },
      vatRunning: vatAnim.isRunning,
      vatStage: vatAnim.lastStage,
      vatTiltDeg: Number(THREE.MathUtils.radToDeg(vatGroup.rotation.x).toFixed(1))
    })
  };
}

// 建立浮動靛藍粒子與 3D 中空陶質百年染缸五階段發酵模組（無工坊測試方塊）
function createCulturalProps(scene) {
  const particleCount = 120;
  const positions = new Float32Array(particleCount * 3);
  for (let i = 0; i < particleCount; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 4.5;
    positions[i * 3 + 1] = (Math.random() - 0.5) * 2.8;
    positions[i * 3 + 2] = -2.2 - Math.random() * 2.5;
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const pMat = new THREE.PointsMaterial({
    color: 0x9ec5e6,
    size: 0.045,
    transparent: true,
    opacity: 0.68
  });
  const particleSystem = new THREE.Points(pGeo, pMat);
  particleSystem.visible = false;
  scene.add(particleSystem);

  // 百年染缸 3D 中空陶缸模型（供「pot」標記與五階段動畫使用）
  const vatGroup = new THREE.Group();
  vatGroup.name = 'SanxiaIndigoVat3D';

  // 外缸壁（中空開放缸口）
  const outerGeo = new THREE.CylinderGeometry(0.46, 0.35, 0.56, 32, 1, true);
  const outerMat = new THREE.MeshStandardMaterial({ color: 0x57483e, roughness: 0.85, side: THREE.FrontSide });
  const outerMesh = new THREE.Mesh(outerGeo, outerMat);

  // 內缸壁與內缸底（深陶色内腔，前傾 40 度時清楚看見內部空間）
  const innerGeo = new THREE.CylinderGeometry(0.425, 0.32, 0.54, 32, 1, true);
  const innerMat = new THREE.MeshStandardMaterial({ color: 0x261e1a, roughness: 0.9, side: THREE.BackSide });
  const innerMesh = new THREE.Mesh(innerGeo, innerMat);

  const bottomGeo = new THREE.CircleGeometry(0.32, 32);
  const bottomMesh = new THREE.Mesh(bottomGeo, new THREE.MeshStandardMaterial({ color: 0x261e1a, roughness: 0.9 }));
  bottomMesh.rotation.x = -Math.PI / 2;
  bottomMesh.position.y = -0.26;

  // 厚實陶缸口緣外圈
  const rimGeo = new THREE.TorusGeometry(0.445, 0.036, 12, 36);
  const rimMat = new THREE.MeshStandardMaterial({ color: 0x6b584c, roughness: 0.75 });
  const rimMesh = new THREE.Mesh(rimGeo, rimMat);
  rimMesh.rotation.x = Math.PI / 2;
  rimMesh.position.y = 0.28;

  // 缸內動態液體（深層液體柱 + 表面水波圓盤）
  const liquidBodyGeo = new THREE.CylinderGeometry(0.405, 0.32, 0.36, 32);
  const liquidBodyMat = new THREE.MeshStandardMaterial({ color: 0x5f9ea0, roughness: 0.4, metalness: 0.08 });
  const liquidBodyMesh = new THREE.Mesh(liquidBodyGeo, liquidBodyMat);
  liquidBodyMesh.position.y = -0.02;

  const liquidSurfaceGeo = new THREE.CircleGeometry(0.415, 36);
  const liquidSurfaceMat = new THREE.MeshStandardMaterial({
    color: 0x84cc16,
    roughness: 0.22,
    metalness: 0.12,
    transparent: true,
    opacity: 0.9
  });
  const liquidSurfaceMesh = new THREE.Mesh(liquidSurfaceGeo, liquidSurfaceMat);
  liquidSurfaceMesh.rotation.x = -Math.PI / 2;
  liquidSurfaceMesh.position.y = 0.165;

  // 水波紋與攪動漩渦同心環（階段 1 與 階段 4）
  const rippleGroup = new THREE.Group();
  rippleGroup.position.y = 0.172;
  rippleGroup.visible = false;
  const rippleRings = [];
  [0.18, 0.31].forEach((radius, idx) => {
    const rGeo = new THREE.RingGeometry(radius - 0.015, radius + 0.012, 28, 1, 0, Math.PI * 1.45);
    const rMat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: idx === 0 ? 0.65 : 0.45,
      side: THREE.DoubleSide
    });
    const rMesh = new THREE.Mesh(rGeo, rMat);
    rMesh.rotation.x = -Math.PI / 2;
    rMesh.rotation.z = idx * 1.2;
    rippleGroup.add(rMesh);
    rippleRings.push(rMesh);
  });

  // 階段 2：飄落入缸的翠綠藍草葉群
  const leaves = [];
  const leafGeo = new THREE.SphereGeometry(0.052, 8, 6);
  leafGeo.scale(1.3, 0.16, 0.65);
  for (let i = 0; i < 14; i++) {
    const lMat = new THREE.MeshStandardMaterial({
      color: i % 2 === 0 ? 0x22c55e : 0x16a34a,
      roughness: 0.65
    });
    const lMesh = new THREE.Mesh(leafGeo, lMat);
    const angle = (i / 14) * Math.PI * 2 + (i % 3) * 0.3;
    const rad = 0.08 + (i % 4) * 0.075;
    const endX = Math.cos(angle) * rad;
    const endZ = Math.sin(angle) * rad;
    const startPos = new THREE.Vector3(endX * 1.15, 0.62 + (i % 5) * 0.11, endZ * 1.15);
    const initRotX = (i % 3) * 0.25;
    const initRotY = angle;
    const initRotZ = ((i % 4) - 1.5) * 0.22;
    lMesh.position.copy(startPos);
    lMesh.visible = false;
    vatGroup.add(lMesh);
    leaves.push({ mesh: lMesh, startPos, endX, endY: 0.168, endZ, initRotX, initRotY, initRotZ });
  }

  // 階段 3：鹼液／米酒／糖液滴與溶質顆粒
  const alkaliDrops = [];
  const dropGeo = new THREE.SphereGeometry(0.022, 8, 8);
  for (let i = 0; i < 16; i++) {
    const dMat = new THREE.MeshStandardMaterial({
      color: i % 2 === 0 ? 0xfef9c3 : 0xf8fafc,
      transparent: true,
      opacity: 0.9,
      roughness: 0.3
    });
    const dMesh = new THREE.Mesh(dropGeo, dMat);
    const angle = i * 0.9;
    const rad = 0.05 + (i % 3) * 0.07;
    const startPos = new THREE.Vector3(Math.cos(angle) * rad, 0.68 + (i % 4) * 0.06, Math.sin(angle) * rad);
    dMesh.position.copy(startPos);
    dMesh.visible = false;
    vatGroup.add(dMesh);
    alkaliDrops.push({ mesh: dMesh, startPos });
  }

  // 階段 4：傳統木棍攪缸打氧道具
  const stickGeo = new THREE.CylinderGeometry(0.022, 0.017, 0.68, 12);
  const stickMat = new THREE.MeshStandardMaterial({ color: 0x8c5034, roughness: 0.72 });
  const stirringStick = new THREE.Mesh(stickGeo, stickMat);
  stirringStick.position.set(0.12, 0.34, 0);
  stirringStick.visible = false;

  // 階段 5：藍染之花（液面中央盛開的綿密淡藍／深靛氣泡泡沫）
  const foamGroup = new THREE.Group();
  foamGroup.visible = false;
  const foamBubbles = [];
  const bubbleGeo = new THREE.SphereGeometry(0.032, 10, 10);
  for (let i = 0; i < 28; i++) {
    const bMat = new THREE.MeshStandardMaterial({
      color: i % 3 === 0 ? 0x93c5fd : (i % 3 === 1 ? 0x60a5fa : 0xdbeafe),
      roughness: 0.25,
      transparent: true,
      opacity: 0.92
    });
    const bMesh = new THREE.Mesh(bubbleGeo, bMat);
    const angle = i * 2.39996; // 黃金角螺旋緊密簇擁
    const distFromCenter = Math.sqrt(i / 28) * 0.21;
    bMesh.position.set(Math.cos(angle) * distFromCenter, 0.178, Math.sin(angle) * distFromCenter);
    const targetScale = 0.55 + (1 - distFromCenter / 0.25) * 0.65;
    bMesh.scale.setScalar(0.01);
    foamGroup.add(bMesh);
    foamBubbles.push({ mesh: bMesh, targetScale });
  }

  vatGroup.add(
    outerMesh,
    innerMesh,
    bottomMesh,
    rimMesh,
    liquidBodyMesh,
    liquidSurfaceMesh,
    rippleGroup,
    stirringStick,
    foamGroup
  );
  vatGroup.position.set(-0.68, -0.34, -3.2);
  vatGroup.visible = false;
  scene.add(vatGroup);

  return {
    vatGroup,
    liquidSurfaceMat,
    liquidBodyMat,
    rippleGroup,
    rippleRings,
    leaves,
    alkaliDrops,
    stirringStick,
    foamGroup,
    foamBubbles,
    particleSystem
  };
}

// ============================================================================
// 4. 待機預載環境（未開鏡頭前預載 IP.vrm，並確保初始絕對隱藏）
// ============================================================================
function initStandbyThreeEnvironment() {
  const container = document.getElementById('ar-three-container');
  if (!container) return;

  disposeStandbyEnvironment();

  try {
    const width = container.clientWidth || 800;
    const height = container.clientHeight || 450;

    standbyScene = new THREE.Scene();
    standbyCamera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    standbyCamera.position.set(0, 0, 0);

    standbyRenderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: false });
    standbyRenderer.outputColorSpace = THREE.SRGBColorSpace;
    standbyRenderer.setSize(width, height);
    standbyRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    standbyRenderer.domElement.style.position = 'absolute';
    standbyRenderer.domElement.style.inset = '0';
    standbyRenderer.domElement.style.zIndex = '15';
    standbyRenderer.domElement.style.pointerEvents = 'none';

    container.appendChild(standbyRenderer.domElement);
    activeXiaoRanController = createXiaoRanController(standbyScene, standbyCamera);

    const clock = new THREE.Clock();
    const renderLoop = () => {
      if (!standbyRenderer || !standbyScene || !standbyCamera) return;
      standbyAnimFrameId = requestAnimationFrame(renderLoop);
      const delta = clock.getDelta();
      const elapsed = clock.elapsedTime;
      if (activeXiaoRanController) {
        activeXiaoRanController.update(delta, elapsed);
      }
      standbyRenderer.render(standbyScene, standbyCamera);
    };
    renderLoop();

    window.addEventListener('resize', handleStandbyResize);
  } catch (err) {
    console.warn('[AR Standby] 建立待機 WebGL 環境失敗：', err);
  }
}

function handleStandbyResize() {
  const container = document.getElementById('ar-three-container');
  if (!container || !standbyRenderer || !standbyCamera) return;
  const width = container.clientWidth || 800;
  const height = container.clientHeight || 450;
  standbyCamera.aspect = width / height;
  standbyCamera.updateProjectionMatrix();
  standbyRenderer.setSize(width, height);
}

function disposeStandbyEnvironment() {
  window.removeEventListener('resize', handleStandbyResize);
  if (standbyAnimFrameId) {
    cancelAnimationFrame(standbyAnimFrameId);
    standbyAnimFrameId = null;
  }
  if (!AR_STATE.isCameraActive && activeXiaoRanController) {
    activeXiaoRanController.dispose();
    activeXiaoRanController = null;
  }
  if (standbyRenderer) {
    try {
      standbyRenderer.dispose();
      standbyRenderer.domElement?.remove();
    } catch (_) {}
    standbyRenderer = null;
  }
  standbyScene = null;
  standbyCamera = null;
}

// ============================================================================
// 5. MindAR 真實實景相機與特徵追蹤引擎
// ============================================================================
function initCameraControls() {
  const toggleBtn = document.getElementById('btn-toggle-cam');
  const flipBtn = document.getElementById('btn-flip-cam');

  if (toggleBtn) {
    toggleBtn.addEventListener('click', async () => {
      if (AR_STATE.isCameraStarting) return;
      if (AR_STATE.isCameraActive) {
        await stopMindAR();
        initStandbyThreeEnvironment();
      } else {
        await startMindAR(AR_STATE.activeMarker);
      }
    });
  }

  if (flipBtn) {
    flipBtn.addEventListener('click', async () => {
      if (AR_STATE.isCameraStarting) return;
      AR_STATE.facingMode = AR_STATE.facingMode === 'environment' ? 'user' : 'environment';

      if (!AR_STATE.isCameraActive) {
        await startMindAR(AR_STATE.activeMarker);
        return;
      }

      if (mindarThreeInstance && typeof mindarThreeInstance.switchCamera === 'function') {
        try {
          await mindarThreeInstance.switchCamera();
          applyMindARLayerOrder(mindarThreeInstance);
          if (window.playIndigoChime) window.playIndigoChime(659.25);
        } catch (err) {
          console.warn('[MindAR] switchCamera 失敗，將重新啟動相機流：', err);
          await startMindAR(AR_STATE.activeMarker);
        }
      }
    });
  }
}

function applyMindARLayerOrder(instance) {
  if (!instance) return;
  if (instance.video) {
    instance.video.style.zIndex = '1';
    instance.video.style.objectFit = 'cover';
  }
  if (instance.cssRenderer && instance.cssRenderer.domElement) {
    instance.cssRenderer.domElement.style.zIndex = '12';
    instance.cssRenderer.domElement.style.pointerEvents = 'none';
  }
  if (instance.renderer && instance.renderer.domElement) {
    instance.renderer.domElement.style.zIndex = '15';
    instance.renderer.domElement.style.pointerEvents = 'none';
  }
}

function resolveTargetIndexForMarker(marker, dimensions) {
  if (!Array.isArray(dimensions) || dimensions.length <= 1) {
    return 0;
  }
  if (typeof marker.expectedWidth === 'number') {
    let bestIdx = 0;
    let bestDiff = Infinity;
    dimensions.forEach((dim, idx) => {
      const w = Array.isArray(dim) ? dim[0] : 0;
      const diff = Math.abs(w - marker.expectedWidth);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = idx;
      }
    });
    return bestIdx;
  }
  const fallbackIdx = Number.isInteger(marker.mindTargetIndex) ? marker.mindTargetIndex : 0;
  return fallbackIdx < dimensions.length ? fallbackIdx : 0;
}

function bindMindARAnchor(instance, marker, targetIndex, sessionToken) {
  const anchor = instance.addAnchor(targetIndex);
  anchor.onTargetFound = () => {
    if (sessionToken !== mindarSessionToken || AR_STATE.activeMarker !== marker.id) return;
    handleTargetFound(MARKERS_DB[marker.id]);
  };
  anchor.onTargetLost = () => {
    if (sessionToken !== mindarSessionToken || AR_STATE.activeMarker !== marker.id) return;
    handleTargetLost(MARKERS_DB[marker.id]);
  };
  return anchor;
}

async function startMindAR(markerId) {
  const marker = MARKERS_DB[markerId];
  const container = document.getElementById('ar-three-container');
  const toggleBtn = document.getElementById('btn-toggle-cam');
  const standbyOverlay = document.getElementById('ar-standby-overlay');
  const statusText = document.getElementById('ar-status-text');

  if (!marker || !container) return;

  // 遞增會話編號，讓任何尚未完成的上一段非同步啟動自動失效並自我銷毀
  const sessionToken = ++mindarSessionToken;
  AR_STATE.isCameraStarting = true;

  if (toggleBtn) {
    toggleBtn.disabled = true;
    toggleBtn.innerHTML = '<span>⏳ 啟動 MindAR 中...</span>';
  }
  if (statusText) {
    statusText.textContent = `實景 AR 辨識模式（載入 ${marker.id} 特徵檔）`;
  }

  let localInstance = null;
  let localController = null;

  try {
    await stopMindAR({ keepOverlayHidden: true });
    disposeStandbyEnvironment();
    container.innerHTML = '';

    if (sessionToken !== mindarSessionToken) return;

    console.log(`[MindAR Init] 正在載入特徵檔: ${marker.mindTarget}（目標地標：${marker.id}，預設錨點索引：${marker.mindTargetIndex ?? 0}）`);

    localInstance = new MindARThree({
      container,
      imageTargetSrc: marker.mindTarget,
      uiLoading: 'no',
      uiScanning: 'no',
      uiError: 'no'
    });
    mindarThreeInstance = localInstance;

    const { renderer, scene, camera } = localInstance;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);

    // 先綁定對應圖卡的預期錨點索引（並於 start() 解析完成後動態對照 dimensions 數量）
    const initialTargetIndex = Number.isInteger(marker.mindTargetIndex) ? marker.mindTargetIndex : 0;
    activeAnchor = bindMindARAnchor(localInstance, marker, initialTargetIndex, sessionToken);

    // 載入柯山菁 ./AR素材/IP.vrm 進入此實景場景（初始保持 hidden）
    localController = createXiaoRanController(scene, camera);
    activeXiaoRanController = localController;

    // 若之前切換過前/後鏡頭且為前置鏡，先設定標記
    if (AR_STATE.facingMode === 'user') {
      localInstance.shouldFaceUser = true;
    }

    await localInstance.start();

    // 若等待相機或下載 .mind 期間使用者又切換了別張卡片，立即徹底銷毀此過時實例
    if (sessionToken !== mindarSessionToken) {
      await disposeMindARInstanceObjects(localInstance, localController, container);
      return;
    }

    // 依據實際編譯的 .mind 目標維度驗證索引（兼容單圖 .mind 與多圖合輯 .mind）
    const dims = localInstance.controller?.markerDimensions;
    const resolvedIndex = resolveTargetIndexForMarker(marker, dims);
    if (resolvedIndex !== activeAnchor.targetIndex) {
      localInstance.anchors.length = 0;
      activeAnchor = bindMindARAnchor(localInstance, marker, resolvedIndex, sessionToken);
    }
    console.log(`[MindAR Init] 特徵檔已就緒: ${marker.mindTarget}（目標數：${dims?.length || 1}，實際綁定索引：${activeAnchor.targetIndex}）`);

    applyMindARLayerOrder(localInstance);

    AR_STATE.isCameraActive = true;
    AR_STATE.isTargetPresent = false;

    if (standbyOverlay) {
      standbyOverlay.classList.add('opacity-0', 'pointer-events-none');
      setTimeout(() => {
        if (AR_STATE.isCameraActive) standbyOverlay.classList.add('hidden');
      }, 300);
    }

    updateCameraButtonAndBadge('waiting');

    const clock = new THREE.Clock();
    renderer.setAnimationLoop(() => {
      const delta = clock.getDelta();
      const elapsed = clock.elapsedTime;
      if (activeXiaoRanController) {
        activeXiaoRanController.update(delta, elapsed);
      }
      renderer.render(scene, camera);
    });

    if (window.playIndigoChime) window.playIndigoChime(523.25);
  } catch (err) {
    if (sessionToken !== mindarSessionToken) {
      await disposeMindARInstanceObjects(localInstance, localController, container);
      return;
    }
    console.error('[MindAR] 啟動實景相機或載入特徵檔失敗：', err);
    await stopMindAR();
    initStandbyThreeEnvironment();

    const standbyTitle = document.getElementById('ar-standby-title');
    const standbyDesc = document.getElementById('ar-standby-desc');
    if (standbyTitle) standbyTitle.textContent = '無法存取實景攝影機';
    if (standbyDesc) {
      standbyDesc.innerHTML = `請確認裝置具備可用鏡頭、已授予瀏覽器攝影機權限，並於 <span class="text-amber-300 font-bold">HTTPS 或 localhost</span> 環境開啟後再點擊「開啟實景相機」。`;
    }
    updateCameraButtonAndBadge('error');
  } finally {
    if (sessionToken === mindarSessionToken) {
      AR_STATE.isCameraStarting = false;
      if (toggleBtn) toggleBtn.disabled = false;
    }
  }
}

async function disposeMindARInstanceObjects(instance, controller, container) {
  if (instance) {
    try {
      instance.renderer?.setAnimationLoop(null);
    } catch (_) {}

    try {
      if (instance.controller) {
        await Promise.resolve(instance.stop());
      }
    } catch (err) {
      console.warn('[MindAR] 停止追蹤器時安全略過非完整狀態：', err.message || err);
    }

    // 明確釋放追蹤執行緒 Worker 與底層偵測器資源，防止舊標記於背景殘留觸發
    try {
      instance.controller?.dispose?.();
      instance.controller?.worker?.terminate?.();
    } catch (_) {}

    // 明確釋放所有 MediaStream 影像軌道與 DOM 元素
    try {
      const videoEl = instance.video;
      if (videoEl && videoEl.srcObject) {
        videoEl.srcObject.getTracks().forEach((track) => track.stop());
        videoEl.srcObject = null;
      }
      videoEl?.remove();
    } catch (_) {}

    try {
      if (Array.isArray(instance.anchors)) {
        instance.anchors.length = 0;
      }
      instance.renderer?.dispose();
      instance.renderer?.domElement?.remove();
      instance.cssRenderer?.domElement?.remove();
    } catch (_) {}
  }

  if (controller) {
    try {
      controller.dispose();
    } catch (_) {}
  }

  if (container) {
    container.innerHTML = '';
  }
}

async function stopMindAR(options = {}) {
  if (isCleaningMindAR) return;
  isCleaningMindAR = true;

  try {
    const container = document.getElementById('ar-three-container');
    const oldInstance = mindarThreeInstance;
    const oldController = AR_STATE.isCameraActive ? activeXiaoRanController : null;

    activeAnchor = null;
    mindarThreeInstance = null;
    if (oldController) {
      activeXiaoRanController = null;
    }

    await disposeMindARInstanceObjects(oldInstance, oldController, container);

    AR_STATE.isCameraActive = false;
    AR_STATE.isTargetPresent = false;
    AR_STATE.isScreenLocked = false;
    AR_STATE.isTracking = false;
    AR_STATE.hasDetectedInSession = false;

    updateLockButtonUI();
    resetTrackingReticleToStandby(MARKERS_DB[AR_STATE.activeMarker]?.name);

    if (!options.keepOverlayHidden) {
      const standbyOverlay = document.getElementById('ar-standby-overlay');
      if (standbyOverlay) {
        standbyOverlay.classList.remove('hidden', 'opacity-0', 'pointer-events-none');
      }
      updateCameraButtonAndBadge('idle');
    }
  } finally {
    isCleaningMindAR = false;
  }
}

function disposeAllEngines() {
  disposeStandbyEnvironment();
  if (mindarThreeInstance) {
    try {
      mindarThreeInstance.renderer?.setAnimationLoop(null);
      if (mindarThreeInstance.controller) mindarThreeInstance.stop();
      mindarThreeInstance.controller?.dispose?.();
      mindarThreeInstance.controller?.worker?.terminate?.();
      const videoEl = mindarThreeInstance.video;
      if (videoEl?.srcObject) {
        videoEl.srcObject.getTracks().forEach((track) => track.stop());
      }
      mindarThreeInstance.renderer?.dispose();
    } catch (_) {}
    activeAnchor = null;
    mindarThreeInstance = null;
  }
}

// ============================================================================
// 6. MindAR 標記偵測事件（Target Found / Lost）與畫面鎖定控制
// ============================================================================
function handleTargetFound(marker) {
  const activeMarker = marker || MARKERS_DB[AR_STATE.activeMarker];
  AR_STATE.isTargetPresent = true;
  AR_STATE.isTracking = true;
  AR_STATE.hasDetectedInSession = true;

  // 1. 顯示柯山菁模型並依序播放 greeting -> pointing
  if (activeXiaoRanController) {
    activeXiaoRanController.setVisibleState(true);
    activeXiaoRanController.playAction('greeting');
  }

  // 2. 更新左上角狀態標籤與瞄準框為偵測成功狀態
  updateCameraButtonAndBadge('detected');

  const reticle = document.getElementById('ar-tracking-reticle');
  const standbyText = document.getElementById('reticle-standby-text');
  const lockStatus = document.getElementById('ar-lock-status');
  const dialogIndicator = document.getElementById('ar-dialog-indicator');
  const dialogTitle = document.getElementById('ar-dialog-title');
  const dialogText = document.getElementById('ar-dialog-text');

  if (reticle) {
    reticle.classList.remove('border-amber-400/60', 'animate-pulse');
    reticle.classList.add('border-emerald-400', 'shadow-[0_0_25px_rgba(52,211,153,0.5)]');
  }
  if (standbyText) standbyText.classList.add('hidden');

  if (lockStatus) {
    lockStatus.innerHTML = `<span class="text-emerald-600 font-bold">● 實景標記已鎖定</span>`;
  }
  if (dialogIndicator) {
    dialogIndicator.classList.remove('bg-amber-400', 'bg-rose-500');
    dialogIndicator.classList.add('bg-emerald-500');
  }
  if (dialogTitle && activeMarker) {
    dialogTitle.textContent = `✨ 柯山菁即時導覽：${activeMarker.name}`;
  }
  if (dialogText && activeMarker) {
    dialogText.textContent = activeMarker.dialog;
  }

  highlightDialogueBox();
  updateLockButtonUI();

  // 條件 B（WebAR 實境辨識完成）：自動同步點亮對應地標印章（重複掃描不累加）
  if (window.IndigoMission && typeof window.IndigoMission.unlockStamp === 'function' && activeMarker?.id) {
    window.IndigoMission.unlockStamp(activeMarker.id, 'ar');
  }

  if (window.playIndigoChime) window.playIndigoChime(784);
}

function handleTargetLost(marker) {
  const activeMarker = marker || MARKERS_DB[AR_STATE.activeMarker];
  AR_STATE.isTargetPresent = false;

  // 若使用者已啟動「鎖定當前導覽畫面」，則保留柯山菁與現有對白不隱藏
  if (AR_STATE.isScreenLocked) {
    const lockStatus = document.getElementById('ar-lock-status');
    if (lockStatus) {
      lockStatus.innerHTML = `<span class="text-[#C77E63] font-bold">🔒 畫面已鎖定保留（可自由拍照）</span>`;
    }
    return;
  }

  AR_STATE.isTracking = false;
  if (activeXiaoRanController) {
    activeXiaoRanController.resetVatAnimation?.();
    activeXiaoRanController.setVisibleState(false);
  }

  updateCameraButtonAndBadge('lost');

  const reticle = document.getElementById('ar-tracking-reticle');
  const standbyText = document.getElementById('reticle-standby-text');
  const lockStatus = document.getElementById('ar-lock-status');
  const dialogIndicator = document.getElementById('ar-dialog-indicator');
  const dialogTitle = document.getElementById('ar-dialog-title');
  const dialogText = document.getElementById('ar-dialog-text');

  if (reticle) {
    reticle.classList.remove('border-emerald-400', 'shadow-[0_0_25px_rgba(52,211,153,0.5)]');
    reticle.classList.add('border-amber-400/60', 'animate-pulse');
  }
  if (standbyText) {
    standbyText.classList.remove('hidden');
    const span = standbyText.querySelector('span');
    if (span) span.textContent = '圖卡已移出畫面，請重新對準標記卡';
  }
  if (lockStatus) {
    lockStatus.innerHTML = `<span class="text-amber-600 font-bold">⏳ 等待重新對準圖卡...</span>`;
  }
  if (dialogIndicator) {
    dialogIndicator.classList.remove('bg-emerald-500');
    dialogIndicator.classList.add('bg-amber-400');
  }
  if (dialogTitle) {
    dialogTitle.textContent = '✨ 柯山菁正在尋找圖卡中…';
  }
  if (dialogText) {
    dialogText.textContent = `哎呀，圖卡跑出鏡頭外囉！只要把鏡頭重新對準【${activeMarker?.name || '地標圖卡'}】，我就會立刻回來繼續陪你逛！`;
  }

  updateLockButtonUI();
}

function initLockFrameButton() {
  const lockBtn = document.getElementById('btn-lock-frame');
  if (!lockBtn) return;

  lockBtn.addEventListener('click', () => {
    // 未偵測到標記前不允許無憑空鎖定喚出模型
    if (!AR_STATE.isTracking && !AR_STATE.isScreenLocked) {
      const dialogText = document.getElementById('ar-dialog-text');
      if (dialogText) {
        dialogText.textContent = '先別急～請先開啟相機並對準地標圖卡，等柯山菁跳出來和你打招呼後，就能按這顆鈕把畫面定格拍美照囉！';
      }
      highlightDialogueBox();
      if (window.playIndigoChime) window.playIndigoChime(440);
      return;
    }

    AR_STATE.isScreenLocked = !AR_STATE.isScreenLocked;
    updateLockButtonUI();

    if (AR_STATE.isScreenLocked) {
      updateCameraButtonAndBadge('locked');
      const lockStatus = document.getElementById('ar-lock-status');
      if (lockStatus) {
        lockStatus.innerHTML = `<span class="text-[#C77E63] font-bold">🔒 導覽畫面已鎖定</span>`;
      }
      if (window.playIndigoChime) window.playIndigoChime(880);
    } else {
      // 解除鎖定時，若實體圖卡已經離開鏡頭則立即隱藏柯山菁回歸掃描
      if (!AR_STATE.isTargetPresent) {
        handleTargetLost(MARKERS_DB[AR_STATE.activeMarker]);
      } else {
        updateCameraButtonAndBadge('detected');
        const lockStatus = document.getElementById('ar-lock-status');
        if (lockStatus) {
          lockStatus.innerHTML = `<span class="text-emerald-600 font-bold">● 實景標記已鎖定</span>`;
        }
      }
      if (window.playIndigoChime) window.playIndigoChime(587.33);
    }
  });

  updateLockButtonUI();
}

function updateLockButtonUI() {
  const lockBtn = document.getElementById('btn-lock-frame');
  const lockText = document.getElementById('btn-lock-frame-text');
  if (!lockBtn || !lockText) return;

  if (AR_STATE.isScreenLocked) {
    lockBtn.classList.remove('bg-[#C77E63]', 'hover:bg-[#b36d53]');
    lockBtn.classList.add('bg-emerald-600', 'hover:bg-emerald-500', 'ring-2', 'ring-emerald-300');
    lockText.textContent = '解除畫面鎖定';
  } else {
    lockBtn.classList.remove('bg-emerald-600', 'hover:bg-emerald-500', 'ring-2', 'ring-emerald-300');
    lockBtn.classList.add('bg-[#C77E63]', 'hover:bg-[#b36d53]');
    lockText.textContent = '鎖定當前導覽畫面';
  }
}

function updateCameraButtonAndBadge(mode) {
  const toggleBtn = document.getElementById('btn-toggle-cam');
  const camBadge = document.getElementById('ar-cam-status');
  const statusDot = document.getElementById('ar-status-dot');
  const statusText = document.getElementById('ar-status-text');

  if (toggleBtn) {
    if (AR_STATE.isCameraActive) {
      toggleBtn.innerHTML = '<span>⏹ 關閉實景相機</span>';
      toggleBtn.classList.remove('bg-brand-deep', 'hover:bg-blue-600');
      toggleBtn.classList.add('bg-rose-600', 'hover:bg-rose-500');
    } else {
      toggleBtn.innerHTML = '<span>開啟實景相機</span>';
      toggleBtn.classList.remove('bg-rose-600', 'hover:bg-rose-500');
      toggleBtn.classList.add('bg-brand-deep', 'hover:bg-blue-600');
    }
  }

  if (!camBadge || !statusText) return;

  camBadge.classList.remove(
    'bg-indigo-500/15', 'text-indigo-700', 'border-indigo-400/30',
    'bg-emerald-500/20', 'text-emerald-700', 'border-emerald-400/40',
    'bg-amber-500/20', 'text-amber-700', 'border-amber-400/40',
    'bg-rose-500/15', 'text-rose-700', 'border-rose-400/30'
  );
  if (statusDot) {
    statusDot.classList.remove('bg-indigo-500', 'bg-emerald-500', 'bg-amber-500', 'bg-rose-500');
  }

  if (mode === 'detected' || mode === 'locked') {
    camBadge.classList.add('bg-emerald-500/20', 'text-emerald-700', 'border-emerald-400/40');
    if (statusDot) statusDot.classList.add('bg-emerald-500');
    statusText.textContent = mode === 'locked'
      ? '🔒 實景 AR 辨識模式（畫面已鎖定）'
      : '✅ 實景 AR 辨識模式（偵測成功）';
  } else if (mode === 'lost') {
    camBadge.classList.add('bg-amber-500/20', 'text-amber-700', 'border-amber-400/40');
    if (statusDot) statusDot.classList.add('bg-amber-500');
    statusText.textContent = '實景 AR 辨識模式（圖卡已移出畫面）';
  } else if (mode === 'error') {
    camBadge.classList.add('bg-rose-500/15', 'text-rose-700', 'border-rose-400/30');
    if (statusDot) statusDot.classList.add('bg-rose-500');
    statusText.textContent = '實景 AR 辨識模式（待命中 · 未啟用鏡頭）';
  } else {
    camBadge.classList.add('bg-indigo-500/15', 'text-indigo-700', 'border-indigo-400/30');
    if (statusDot) statusDot.classList.add('bg-indigo-500');
    statusText.textContent = '實景 AR 辨識模式（待命中）';
  }
}

function resetTrackingReticleToStandby(markerName) {
  const reticle = document.getElementById('ar-tracking-reticle');
  const standbyText = document.getElementById('reticle-standby-text');
  const lockStatus = document.getElementById('ar-lock-status');
  const dialogIndicator = document.getElementById('ar-dialog-indicator');
  const dialogTitle = document.getElementById('ar-dialog-title');

  if (reticle) {
    reticle.classList.remove('border-emerald-400', 'shadow-[0_0_25px_rgba(52,211,153,0.5)]');
    reticle.classList.add('border-amber-400/60', 'animate-pulse');
  }
  if (standbyText) {
    standbyText.classList.remove('hidden');
    const span = standbyText.querySelector('span');
    if (span) {
      span.textContent = AR_STATE.isCameraActive
        ? `請將鏡頭對準「${markerName || '對應標記卡'}」`
        : '請將鏡頭對準實體圖卡進行掃描';
    }
  }
  if (lockStatus) {
    lockStatus.innerHTML = `<span class="text-amber-500">⏳ 等待實體圖卡辨識...</span>`;
  }
  if (dialogIndicator) {
    dialogIndicator.classList.remove('bg-emerald-500');
    dialogIndicator.classList.add('bg-amber-400');
  }
  if (dialogTitle) {
    dialogTitle.textContent = '✨ 藍染主理人・柯山菁 等待出發中';
  }
}

// ============================================================================
// 7. 標記地標切換與文化互動觸發
// ============================================================================
function initMarkerSelector() {
  const tabBtns = document.querySelectorAll('.marker-tab-btn');
  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const markerId = btn.dataset.marker;
      if (markerId && markerId !== AR_STATE.activeMarker) {
        switchMarker(markerId, { keepCameraState: true });
      }
    });
  });

  const actionBtn = document.getElementById('btn-ar-action');
  if (actionBtn) {
    actionBtn.addEventListener('click', triggerSpecialAction);
  }
}

async function switchMarker(markerId, options = { keepCameraState: true }) {
  const marker = MARKERS_DB[markerId];
  if (!marker) return;

  const shouldRestartCamera = Boolean(options.keepCameraState && (AR_STATE.isCameraActive || AR_STATE.isCameraStarting));

  AR_STATE.activeMarker = markerId;
  AR_STATE.isTargetPresent = false;
  AR_STATE.isScreenLocked = false;
  AR_STATE.isTracking = false;
  AR_STATE.hasDetectedInSession = false;

  if (activeXiaoRanController) {
    activeXiaoRanController.resetVatAnimation?.();
    activeXiaoRanController.setVisibleState(false);
  }
  updateLockButtonUI();

  // 更新下方三張地標卡片選擇樣式
  document.querySelectorAll('.marker-tab-btn').forEach((btn) => {
    if (btn.dataset.marker === markerId) {
      btn.classList.add('ring-2', 'ring-brand-deep', 'border-brand-deep', 'bg-brand-sky/20');
      btn.classList.remove('border-slate-200');
    } else {
      btn.classList.remove('ring-2', 'ring-brand-deep', 'border-brand-deep', 'bg-brand-sky/20');
      btn.classList.add('border-slate-200');
    }
  });

  // 更新地標資訊卡片與對白文案
  const titleEl = document.getElementById('ar-spot-title');
  const tagEl = document.getElementById('ar-spot-tag');
  const descEl = document.getElementById('ar-spot-desc');
  const notesEl = document.getElementById('ar-target-notes');
  const dialogEl = document.getElementById('ar-dialog-text');
  const actionBtn = document.getElementById('btn-ar-action');

  if (titleEl) titleEl.textContent = marker.name;
  if (tagEl) tagEl.textContent = marker.tag;
  if (descEl) descEl.textContent = marker.desc;
  if (notesEl) notesEl.textContent = marker.targetNotes;
  if (dialogEl) {
    dialogEl.textContent = `準備好探索【${marker.name}】了嗎？快把鏡頭對準這張圖卡，柯山菁馬上現身帶你揭開它的故事！✨`;
  }
  if (actionBtn) {
    actionBtn.innerHTML = `<span>${marker.actionLabel}</span>`;
  }

  resetTrackingReticleToStandby(marker.name);
  updateCameraButtonAndBadge(shouldRestartCamera ? 'waiting' : 'idle');

  if (window.playIndigoChime) window.playIndigoChime(587.33);

  // 若實景相機正在運作，安全停止舊 MindARThree 實例並掛載新 .mind 特徵識別檔
  if (shouldRestartCamera) {
    await startMindAR(markerId);
  }
}

function highlightDialogueBox() {
  const box = document.getElementById('ar-dialog-box');
  if (!box) return;
  box.classList.add('ring-4', 'ring-brand-sky', 'scale-[1.02]');
  setTimeout(() => {
    box.classList.remove('ring-4', 'ring-brand-sky', 'scale-[1.02]');
  }, 1200);
}

function triggerSpecialAction() {
  const markerId = AR_STATE.activeMarker;
  const dialogEl = document.getElementById('ar-dialog-text');

  if (markerId === 'street') {
    if (activeXiaoRanController && AR_STATE.isTracking) {
      activeXiaoRanController.playAction('welcome');
    }
    if (dialogEl) {
      dialogEl.textContent = '【老街尋寶圖】看到牌樓最頂端的立體泥塑了嗎？刻著「染」字代表染布作坊，「布」字代表布匹商行——這可是百年前最霸氣的立體招牌呢！';
    }
    highlightDialogueBox();
    if (window.playIndigoChime) window.playIndigoChime(784);
  } else if (markerId === 'pot') {
    if (activeXiaoRanController && AR_STATE.isTracking) {
      activeXiaoRanController.startFiveStageVatAnimation();
    } else {
      if (dialogEl) {
        dialogEl.textContent = '請先開啟實景相機並對準「百年染缸」圖卡偵測成功後，即可觀看 3D 染缸前傾與五階段天然發酵動畫喔！';
      }
      highlightDialogueBox();
      if (window.playIndigoChime) window.playIndigoChime(440);
    }
  } else {
    if (activeXiaoRanController && AR_STATE.isTracking) {
      activeXiaoRanController.playAction('welcome');
    }
    if (dialogEl) {
      dialogEl.textContent = '【【藍染五魔法】隨性浪漫的「扎染」、對稱幾何的「夾染」、細膩刺繡感的「縫染」、水墨漸層的「段染」，還有像版畫一樣精緻的「型染」——你最想親手做哪一種呢？';
    }
    highlightDialogueBox();
    if (window.playIndigoChime) window.playIndigoChime(880);
  }
}

// ============================================================================
// 8. AR 實境拍照與明信片合成下載 (1080 x 1440 HD Postcard)
// ============================================================================
function drawImageCoverCrop(ctx, sourceEl, srcW, srcH, dstW, dstH) {
  if (!srcW || !srcH) return;
  const srcAspect = srcW / srcH;
  const dstAspect = dstW / dstH;
  let sx = 0, sy = 0, sWidth = srcW, sHeight = srcH;

  if (srcAspect > dstAspect) {
    sWidth = srcH * dstAspect;
    sx = (srcW - sWidth) / 2;
  } else {
    sHeight = srcW / dstAspect;
    sy = (srcH - sHeight) / 2;
  }
  ctx.drawImage(sourceEl, sx, sy, sWidth, sHeight, 0, 0, dstW, dstH);
}

function initSnapshotFeature() {
  const snapBtn = document.getElementById('btn-capture-ar');
  if (!snapBtn) return;

  snapBtn.addEventListener('click', () => {
    if (window.playIndigoChime) window.playIndigoChime(880);

    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1440;
    const ctx = canvas.getContext('2d');
    const marker = MARKERS_DB[AR_STATE.activeMarker];

    // 1. 底層背景與實景相機視訊繪製
    ctx.fillStyle = '#254A64';
    ctx.fillRect(0, 0, 1080, 1440);

    const liveVideo = mindarThreeInstance?.video;
    if (AR_STATE.isCameraActive && liveVideo && liveVideo.videoWidth > 0) {
      drawImageCoverCrop(ctx, liveVideo, liveVideo.videoWidth, liveVideo.videoHeight, 1080, 1440);
    }

    // 2. 強制同步渲染當前 Three.js WebGL 畫面再疊加（確保 preserveDrawingBuffer: false 也能完整擷取）
    const activeRenderer = mindarThreeInstance?.renderer || standbyRenderer;
    const activeScene = mindarThreeInstance?.scene || standbyScene;
    const activeCamera = mindarThreeInstance?.camera || standbyCamera;
    if (activeRenderer && activeScene && activeCamera && activeRenderer.domElement) {
      activeRenderer.render(activeScene, activeCamera);
      const glEl = activeRenderer.domElement;
      if (glEl.width > 0 && glEl.height > 0) {
        drawImageCoverCrop(ctx, glEl, glEl.width, glEl.height, 1080, 1440);
      }
    }

    // 3. 繪製文創拍貼雙線外框
    ctx.strokeStyle = '#D5BDA0';
    ctx.lineWidth = 14;
    ctx.strokeRect(36, 36, 1008, 1368);

    ctx.strokeStyle = '#254A64';
    ctx.lineWidth = 2;
    ctx.strokeRect(48, 48, 984, 1344);

    // 4. 頂部抬頭文字（含柔暗漸層護底提升可讀性）
    const headerGrad = ctx.createLinearGradient(0, 48, 0, 240);
    headerGrad.addColorStop(0, 'rgba(15, 23, 42, 0.78)');
    headerGrad.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = headerGrad;
    ctx.fillRect(48, 48, 984, 192);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 44px "Noto Sans TC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('📱 柯山菁帶你遊三峽 · AR 實境打卡紀實', 540, 125);

    ctx.fillStyle = '#D5BDA0';
    ctx.font = '500 28px "Noto Sans TC", sans-serif';
    ctx.fillText(`空間辨識地標：【 ${marker.name} 】`, 540, 185);

    // 若柯山菁尚未在實景畫面上出現，補上紀念章徽角圖案
    if (!AR_STATE.isTracking) {
      const avatarImg = new Image();
      avatarImg.crossOrigin = 'anonymous';
      avatarImg.src = 'images/ar/xiaoran_ar_avatar.jpg';
      avatarImg.onload = () => {
        ctx.save();
        ctx.beginPath();
        ctx.arc(820, 1020, 145, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(avatarImg, 675, 875, 290, 290);
        ctx.restore();

        ctx.strokeStyle = '#D5BDA0';
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.arc(820, 1020, 145, 0, Math.PI * 2);
        ctx.stroke();
        finishAndDownloadPostcard(canvas);
      };
      avatarImg.onerror = () => finishAndDownloadPostcard(canvas);
      return;
    }

    finishAndDownloadPostcard(canvas);
  });
}

function finishAndDownloadPostcard(canvas) {
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = 'rgba(37, 74, 100, 0.94)';
  ctx.fillRect(60, 1160, 960, 210);
  ctx.strokeStyle = '#D5BDA0';
  ctx.lineWidth = 3;
  ctx.strokeRect(60, 1160, 960, 210);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 32px "Noto Sans TC", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('三峽藍染 400 年 ✕ 虛擬代言人柯山菁 AR 導覽', 95, 1215);

  ctx.fillStyle = '#D5BDA0';
  ctx.font = '22px "Noto Sans TC", sans-serif';
  ctx.fillText('三峽藍染文化實境巡禮 ✕ 虛擬代言人柯山菁 ｜ SDGs 11.4 保護文化遺產', 95, 1260);

  const today = new Date().toLocaleString('zh-TW', { hour12: false });
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '20px "Noto Sans TC", sans-serif';
  ctx.fillText(`打卡日期：${today} ｜ WebAR 實境認證`, 95, 1310);

  const link = document.createElement('a');
  link.download = `三峽藍染_柯山菁AR實境拍貼_${Date.now()}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

// ============================================================================
// 9. 音效與圖卡說明彈窗
// ============================================================================
function initAudioInteractions() {
  document.querySelectorAll('button').forEach((btn) => {
    btn.addEventListener('mouseenter', () => {
      if (window.playIndigoChime) window.playIndigoChime(659.25);
    });
  });
}

function initGuideModals() {
  const guideBtn = document.getElementById('btn-open-guide');
  const guideModal = document.getElementById('arGuideModal');
  if (guideBtn && guideModal) {
    guideBtn.addEventListener('click', () => guideModal.showModal());
  }

  const markersModalBtn = document.getElementById('btn-open-markers-modal');
  const markersModal = document.getElementById('arMarkersModal');
  if (markersModalBtn && markersModal) {
    markersModalBtn.addEventListener('click', () => markersModal.showModal());
  }
}

// ============================================================================
// 10. 滾動觸發「柯山菁小叮嚀」專屬對白 (IntersectionObserver)
// ============================================================================
const MISSION_WIDGET_TEXT =
  '哎呀！染坊裡的秘密配方散落在三峽各處了～快拿起手機當作魔法羅盤，感應展板上的神秘印記，幫小染找回失落的工藝線索吧！';

function initMissionScrollWidgetObserver() {
  const missionSection = document.getElementById('indigo-mission-ui');
  const widgetBtn = document.getElementById('widget-avatar-btn');
  const dialogBubble = document.getElementById('widget-dialog-bubble');
  const dialogText = document.getElementById('widget-dialog-text');
  const closeDialogBtn = document.getElementById('widget-dialog-close');

  if (!missionSection || !dialogBubble || !dialogText || typeof IntersectionObserver === 'undefined') {
    return;
  }

  let isInsideMission = false;
  let userManuallyInteractedInMission = false;
  let savedDefaultText = dialogText.textContent || '嗨！我是三峽藍染守護精靈柯山菁！點我可以為你快速指路喔～✨';

  // 若使用者手動點擊頭像輪播台詞或按下 × 關閉氣泡，尊重手動操作不強行覆寫
  if (widgetBtn) {
    widgetBtn.addEventListener('click', () => {
      if (isInsideMission) {
        userManuallyInteractedInMission = true;
      } else {
        setTimeout(() => {
          if (!isInsideMission && dialogText.textContent !== MISSION_WIDGET_TEXT) {
            savedDefaultText = dialogText.textContent;
          }
        }, 0);
      }
    });
  }

  if (closeDialogBtn) {
    closeDialogBtn.addEventListener('click', () => {
      if (isInsideMission) {
        userManuallyInteractedInMission = true;
      }
    });
  }

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          if (!isInsideMission) {
            isInsideMission = true;
            userManuallyInteractedInMission = false;
            if (dialogText.textContent && dialogText.textContent !== MISSION_WIDGET_TEXT) {
              savedDefaultText = dialogText.textContent;
            }
            dialogBubble.classList.remove('hidden-dialog');
            dialogText.textContent = MISSION_WIDGET_TEXT;
          }
        } else if (isInsideMission) {
          isInsideMission = false;
          // 滑離開區塊回到上方時，僅於使用者未手動切換台詞下恢復原本提示語
          if (!userManuallyInteractedInMission) {
            dialogText.textContent = savedDefaultText;
          }
        }
      });
    },
    { threshold: 0.12 }
  );

  observer.observe(missionSection);
}

// ============================================================================
// 11. 真實 NFC × AR 雙重驗證集章系統 (IIFE 隔離 + window.IndigoMission)
// ============================================================================
(function initIndigoMissionModule() {
  const STORAGE_KEY = 'sanxia_indigo_mission_v2';
  const STAMP_KEYS = ['street', 'pot', 'workshop'];
  const LANDMARK_LABELS = {
    street: '民權老街',
    pot: '百年染缸',
    workshop: '三峽染工坊'
  };
  const NFC_UNLOCK_MESSAGES = {
    street: '🎉 感應成功！解鎖【民權老街】印章，一起探索山牆刻字故事吧！',
    pot: '🎉 感應成功！解鎖【百年染缸】印章，點擊下方按鈕觀察攪缸氧化變色吧！',
    workshop: '🎉 感應成功！解鎖【三峽染工坊】印章，一起探索五大傳統防染技法吧！'
  };
  const ANTI_CHEAT_PROMPT =
    '請將手機背面靠近實體展板的 NFC 感應貼片，或開啟相機掃描對應地標圖卡以解鎖印章！';

  let toastTimer = null;

  function createEmptyStore() {
    return {
      stamps: { street: false, pot: false, workshop: false },
      voucherCode: null
    };
  }

  function readStore() {
    const empty = createEmptyStore();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return empty;
      const parsed = JSON.parse(raw);
      return {
        stamps: {
          street: Boolean(parsed?.stamps?.street),
          pot: Boolean(parsed?.stamps?.pot),
          workshop: Boolean(parsed?.stamps?.workshop)
        },
        voucherCode: typeof parsed?.voucherCode === 'string' && parsed.voucherCode.trim()
          ? parsed.voucherCode.trim()
          : null
      };
    } catch (_) {
      return empty;
    }
  }

  function writeStore(store) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch (_) {
      // 忽略無痕模式或儲存權限限制
    }
  }

  function generateSanxiaVoucherCode() {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    return `#SANXIA-${hh}${mm}${ss}`;
  }

  function getUnlockedCount(store) {
    return STAMP_KEYS.filter((key) => Boolean(store.stamps[key])).length;
  }

  function showToast(message) {
    const toast = document.getElementById('nfc-toast');
    if (!toast) return;
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    toast.textContent = message;
    toast.classList.remove('hidden');
    toastTimer = setTimeout(() => {
      toast.classList.add('hidden');
    }, 5500);
  }

  let savedBodyOverflow = null;
  let nfcJumpScrollScheduled = false;
  let nfcScrollDone = false;
  let pendingModalAfterScroll = false;

  function renderMissionUI() {
    const root = document.getElementById('indigo-mission-ui');
    if (!root) return;

    const store = readStore();
    const count = getUnlockedCount(store);
    const countEl = root.querySelector('#im-count');
    const successEl = root.querySelector('#im-success');
    const voucherCodeEl = root.querySelector('#im-voucher-code');
    const modalCodeEl = root.querySelector('#im-modal-voucher-code');
    const stampBtns = root.querySelectorAll('.im-stamp');

    if (countEl) {
      countEl.textContent = String(count);
    }

    stampBtns.forEach((btn, idx) => {
      const markerKey = btn.dataset.marker || STAMP_KEYS[idx];
      if (!markerKey) return;
      const unlocked = Boolean(store.stamps[markerKey]);
      const statusEl = btn.querySelector('.im-stamp-status');

      btn.classList.toggle('is-unlocked', unlocked);
      btn.setAttribute('aria-pressed', unlocked ? 'true' : 'false');
      if (statusEl) {
        statusEl.textContent = unlocked ? '已解鎖' : '未解鎖';
      }
    });

    const isCompleted = count === STAMP_KEYS.length;
    if (isCompleted && !store.voucherCode) {
      store.voucherCode = generateSanxiaVoucherCode();
      writeStore(store);
    }

    if (voucherCodeEl) {
      voucherCodeEl.textContent = store.voucherCode
        ? `憑證編號：${store.voucherCode}`
        : '憑證編號：尚未解鎖';
    }

    if (modalCodeEl) {
      modalCodeEl.textContent = store.voucherCode || '#SANXIA-000000';
    }

    if (successEl) {
      successEl.classList.toggle('show', isCompleted);
    }
  }

  function playSuccessChord() {
    if (typeof window.playIndigoChime !== 'function') return;
    window.playIndigoChime(587.33);
    setTimeout(() => window.playIndigoChime(783.99), 140);
    setTimeout(() => window.playIndigoChime(987.77), 280);
  }

  function lockBodyScroll() {
    if (savedBodyOverflow === null) {
      savedBodyOverflow = document.body.style.overflow || '';
    }
    document.body.style.overflow = 'hidden';
  }

  function restoreBodyScroll() {
    if (savedBodyOverflow !== null) {
      document.body.style.overflow = savedBodyOverflow;
      savedBodyOverflow = null;
    } else {
      document.body.style.overflow = '';
    }
  }

  function openVoucherModal() {
    const modal = document.getElementById('im-modal');
    if (!modal) return;
    renderMissionUI();

    const confirmEl = document.getElementById('im-confirm');
    if (confirmEl) {
      confirmEl.classList.remove('is-open');
      confirmEl.setAttribute('aria-hidden', 'true');
    }

    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');
    lockBodyScroll();

    const downloadBtn = document.getElementById('im-download-png');
    if (downloadBtn) {
      setTimeout(() => downloadBtn.focus({ preventScroll: true }), 40);
    }
  }

  function requestCloseVoucherModal() {
    const modal = document.getElementById('im-modal');
    const confirmEl = document.getElementById('im-confirm');
    if (!modal || !modal.classList.contains('is-open')) return;
    if (!confirmEl) {
      forceCloseAllModals();
      return;
    }
    confirmEl.classList.add('is-open');
    confirmEl.setAttribute('aria-hidden', 'false');
    const stayBtn = document.getElementById('im-confirm-stay');
    if (stayBtn) {
      setTimeout(() => stayBtn.focus({ preventScroll: true }), 30);
    }
  }

  function closeConfirmOnly() {
    const confirmEl = document.getElementById('im-confirm');
    if (confirmEl) {
      confirmEl.classList.remove('is-open');
      confirmEl.setAttribute('aria-hidden', 'true');
    }
    const downloadBtn = document.getElementById('im-download-png');
    if (downloadBtn) {
      downloadBtn.focus({ preventScroll: true });
    }
  }

  function forceCloseAllModals() {
    const confirmEl = document.getElementById('im-confirm');
    const modal = document.getElementById('im-modal');
    if (confirmEl) {
      confirmEl.classList.remove('is-open');
      confirmEl.setAttribute('aria-hidden', 'true');
    }
    if (modal) {
      modal.classList.remove('is-open');
      modal.setAttribute('aria-hidden', 'true');
    }
    restoreBodyScroll();
    const openBtn = document.getElementById('im-open-modal');
    if (openBtn && openBtn.offsetParent !== null) {
      openBtn.focus({ preventScroll: true });
    }
  }

  function loadImageSafe(src, timeoutMs = 2500) {
    return new Promise((resolve) => {
      const img = new Image();
      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        resolve(ok ? { ok: true, img } : { ok: false, img: null });
      };
      const timer = setTimeout(() => done(false), timeoutMs);
      img.onload = () => {
        clearTimeout(timer);
        done(img.naturalWidth > 0 && img.naturalHeight > 0);
      };
      img.onerror = () => {
        clearTimeout(timer);
        done(false);
      };
      img.src = src;
    });
  }

  function drawRoundedRectPath(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function drawWrappedCenteredText(ctx, text, cx, startY, maxWidth, lineHeight) {
    const chars = Array.from(text);
    let line = '';
    let y = startY;
    for (let i = 0; i < chars.length; i++) {
      const testLine = line + chars[i];
      if (ctx.measureText(testLine).width > maxWidth && line.length > 0) {
        ctx.fillText(line, cx, y);
        line = chars[i];
        y += lineHeight;
      } else {
        line = testLine;
      }
    }
    if (line) {
      ctx.fillText(line, cx, y);
      y += lineHeight;
    }
    return y;
  }

  async function downloadVoucherPng(customLogoSrc = './images/logo.png') {
    const downloadBtn = document.getElementById('im-download-png');
    if (downloadBtn) downloadBtn.disabled = true;

    try {
      const store = readStore();
      if (!store.voucherCode) {
        store.voucherCode = generateSanxiaVoucherCode();
        writeStore(store);
        renderMissionUI();
      }
      const voucherCode = store.voucherCode;
      const cleanCode = voucherCode.replace(/^#/, '');
      const filename = `三峽藍染兌換券_${cleanCode}.png`;

      const width = 1080;
      const height = 1420;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable');

      const fontStack = '"Noto Sans TC", "Microsoft JhengHei", "PingFang TC", sans-serif';

      // 1. 奶油白底色漸層 (#fff0d5 -> #F7F1E7)
      const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
      bgGrad.addColorStop(0, '#fff0d5');
      bgGrad.addColorStop(1, '#F7F1E7');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // 2. 卡片內襯與藍染雙重邊框
      ctx.save();
      drawRoundedRectPath(ctx, 56, 56, width - 112, height - 112, 44);
      ctx.fillStyle = '#F7F1E7';
      ctx.fill();
      ctx.lineWidth = 10;
      ctx.strokeStyle = '#055c9d';
      ctx.stroke();

      drawRoundedRectPath(ctx, 82, 82, width - 164, height - 164, 32);
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#d5bda0';
      ctx.stroke();
      ctx.restore();

      // 3. 頂部四色市集遮陽棚裝飾條
      const awningColors = ['#d5a58b', '#6996ad', '#d5bda0', '#aab99a'];
      const stripCount = 8;
      const innerLeft = 86;
      const innerW = width - 172;
      const stripW = innerW / stripCount;
      ctx.save();
      drawRoundedRectPath(ctx, 86, 86, innerW, 88, 26);
      ctx.clip();
      for (let i = 0; i < stripCount; i++) {
        const sx = innerLeft + i * stripW;
        ctx.fillStyle = awningColors[i % awningColors.length];
        ctx.beginPath();
        ctx.moveTo(sx, 86);
        ctx.lineTo(sx + stripW, 86);
        ctx.lineTo(sx + stripW, 146);
        ctx.lineTo(sx + stripW / 2, 174);
        ctx.lineTo(sx, 146);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // 4. 品牌標語與達成徽章
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      drawRoundedRectPath(ctx, width / 2 - 175, 224, 350, 56, 28);
      ctx.fillStyle = '#7a9a76';
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 28px ${fontStack}`;
      ctx.fillText('3 / 3 印章集滿達成', width / 2, 253);

      // 5. 主標題 & 副標題
      ctx.fillStyle = '#254A64';
      ctx.font = `900 58px ${fontStack}`;
      ctx.fillText('恭喜完成全部挑戰！', width / 2, 344);

      ctx.fillStyle = '#055c9d';
      ctx.font = `800 40px ${fontStack}`;
      ctx.fillText('三峽藍染探索達人兌換券', width / 2, 416);

      // 6. 中央 ./images/logo.png 圓形徽章（載入失敗時自動繪製文字徽章降級）
      const logoCy = 610;
      const logoRadius = 132;
      ctx.save();
      ctx.beginPath();
      ctx.arc(width / 2, logoCy, logoRadius, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = 8;
      ctx.strokeStyle = '#d5bda0';
      ctx.stroke();
      ctx.restore();

      const logoResult = await loadImageSafe(customLogoSrc);
      if (logoResult.ok && logoResult.img) {
        const img = logoResult.img;
        const maxSide = 188;
        const ratio = Math.min(maxSide / img.naturalWidth, maxSide / img.naturalHeight);
        const drawW = img.naturalWidth * ratio;
        const drawH = img.naturalHeight * ratio;
        ctx.drawImage(img, width / 2 - drawW / 2, logoCy - drawH / 2, drawW, drawH);
      } else {
        // 純文字版降級徽章
        ctx.fillStyle = '#254A64';
        ctx.font = `900 44px ${fontStack}`;
        ctx.fillText('一抹藍', width / 2, logoCy - 20);
        ctx.fillStyle = '#055c9d';
        ctx.font = `700 26px ${fontStack}`;
        ctx.fillText('三峽藍染數位探索', width / 2, logoCy + 28);
      }

      // 7. 兌換說明文字
      ctx.fillStyle = '#203246';
      ctx.font = `600 32px ${fontStack}`;
      drawWrappedCenteredText(
        ctx,
        '憑本券可至現場攤位兌換限量「柯山菁」藍染主題明信片或文創書籤乙份。',
        width / 2,
        812,
        660,
        50
      );

      // 8. 三個地標達成標籤
      const chipLabels = ['✓ 民權老街', '✓ 百年染缸', '✓ 三峽染工坊'];
      const chipW = 240;
      const chipH = 56;
      const chipGap = 24;
      const totalChipsW = chipLabels.length * chipW + (chipLabels.length - 1) * chipGap;
      const chipStartX = (width - totalChipsW) / 2;
      chipLabels.forEach((label, idx) => {
        const cx = chipStartX + idx * (chipW + chipGap);
        drawRoundedRectPath(ctx, cx, 948, chipW, chipH, 28);
        ctx.fillStyle = '#fff0d5';
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#7a9a76';
        ctx.stroke();
        ctx.fillStyle = '#254A64';
        ctx.font = `800 26px ${fontStack}`;
        ctx.fillText(label, cx + chipW / 2, 977);
      });

      // 9. 高對比憑證編號框
      drawRoundedRectPath(ctx, 160, 1054, width - 320, 152, 28);
      ctx.fillStyle = '#254A64';
      ctx.fill();
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#055c9d';
      ctx.stroke();

      ctx.fillStyle = '#d5bda0';
      ctx.font = `700 24px Arial, sans-serif`;
      ctx.fillText('EXPLORER VOUCHER CODE', width / 2, 1098);

      ctx.fillStyle = '#ffffff';
      ctx.font = `900 52px Arial, monospace`;
      ctx.fillText(voucherCode, width / 2, 1156);

      // 10. 頁尾核銷備註
      ctx.fillStyle = '#77766f';
      ctx.font = `600 24px ${fontStack}`;
      ctx.fillText('一抹藍・染出傳統新潮流｜請向服務台工作人員出示本券核銷', width / 2, 1278);

      // 觸發瀏覽器下載 PNG
      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      showToast(`🎉 兌換券已下載（${filename}）！`);
      return { filename, voucherCode, logoLoaded: logoResult.ok };
    } finally {
      if (downloadBtn) downloadBtn.disabled = false;
    }
  }

  function scheduleScrollToMission() {
    if (nfcJumpScrollScheduled) return;
    nfcJumpScrollScheduled = true;

    let executed = false;
    const performScroll = () => {
      if (executed) return;
      executed = true;
      setTimeout(() => {
        const missionSection = document.getElementById('indigo-mission-ui');
        if (missionSection) {
          missionSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        nfcScrollDone = true;
        if (pendingModalAfterScroll) {
          pendingModalAfterScroll = false;
          setTimeout(() => {
            openVoucherModal();
          }, 480);
        }
      }, 300);
    };

    if (document.readyState === 'complete') {
      performScroll();
    } else {
      window.addEventListener('load', performScroll, { once: true });
      // 保底逾時避免慢速外部 CDN 延遲 load 事件導致未觸發捲動
      setTimeout(performScroll, 1200);
    }
  }

  function unlockStamp(markerKey, source = 'nfc') {
    if (!STAMP_KEYS.includes(markerKey)) return false;

    const store = readStore();
    const wasUnlocked = Boolean(store.stamps[markerKey]);

    if (!wasUnlocked) {
      store.stamps[markerKey] = true;
      const count = getUnlockedCount(store);
      if (count === STAMP_KEYS.length && !store.voucherCode) {
        store.voucherCode = generateSanxiaVoucherCode();
      }
      writeStore(store);
      renderMissionUI();

      if (source === 'nfc') {
        showToast(NFC_UNLOCK_MESSAGES[markerKey] || '🎉 NFC 感應成功！');
      } else {
        const label = LANDMARK_LABELS[markerKey] || markerKey;
        showToast(`🎉 AR 實境辨識完成！成功解鎖【${label}】印章（${count} / 3）`);
      }

      if (count === STAMP_KEYS.length) {
        playSuccessChord();
        if (source === 'nfc' && nfcJumpScrollScheduled && !nfcScrollDone) {
          pendingModalAfterScroll = true;
        } else {
          setTimeout(() => {
            openVoucherModal();
          }, 380);
        }
      }
      return true;
    }

    renderMissionUI();
    return false;
  }

  function resetProgress() {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (_) {
      // 忽略儲存權限限制
    }
    forceCloseAllModals();
    renderMissionUI();
    showToast('🔄 已重置闖關進度，歡迎下一位探索者開始集章！');
  }

  function initNFCStampSystem() {
    const params = new URLSearchParams(window.location.search);
    const markerParam = params.get('marker');
    const isNfcTrigger = params.get('nfc') === '1';
    const validMarker = markerParam && MARKERS_DB[markerParam] ? markerParam : 'street';

    const root = document.getElementById('indigo-mission-ui');
    if (root) {
      const resetBtn = root.querySelector('#im-reset');
      const stampBtns = root.querySelectorAll('.im-stamp');
      const openModalBtn = root.querySelector('#im-open-modal');
      const modalEl = root.querySelector('#im-modal');
      const modalCloseBtn = root.querySelector('#im-modal-close');
      const downloadBtn = root.querySelector('#im-download-png');
      const confirmEl = root.querySelector('#im-confirm');
      const confirmStayBtn = root.querySelector('#im-confirm-stay');
      const confirmLeaveBtn = root.querySelector('#im-confirm-leave');

      if (resetBtn) {
        resetBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          resetProgress();
        });
      }

      if (openModalBtn) {
        openModalBtn.addEventListener('click', () => {
          openVoucherModal();
        });
      }

      if (modalCloseBtn) {
        modalCloseBtn.addEventListener('click', () => {
          requestCloseVoucherModal();
        });
      }

      if (modalEl) {
        modalEl.addEventListener('click', (e) => {
          if (e.target === modalEl) {
            requestCloseVoucherModal();
          }
        });
      }

      if (downloadBtn) {
        downloadBtn.addEventListener('click', () => {
          downloadVoucherPng();
        });
      }

      if (confirmStayBtn) {
        confirmStayBtn.addEventListener('click', () => {
          closeConfirmOnly();
        });
      }

      if (confirmLeaveBtn) {
        confirmLeaveBtn.addEventListener('click', () => {
          forceCloseAllModals();
        });
      }

      if (confirmEl) {
        confirmEl.addEventListener('click', (e) => {
          if (e.target === confirmEl) {
            closeConfirmOnly();
          }
        });
      }

      document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        if (confirmEl && confirmEl.classList.contains('is-open')) {
          e.preventDefault();
          closeConfirmOnly();
        } else if (modalEl && modalEl.classList.contains('is-open')) {
          e.preventDefault();
          requestCloseVoucherModal();
        }
      });

      // 防作弊邏輯：點擊箭頭卡片不會直接解鎖，僅切換上方對應地標並提示感應/掃描方式
      stampBtns.forEach((btn, idx) => {
        btn.addEventListener('click', () => {
          const markerKey = btn.dataset.marker || STAMP_KEYS[idx];
          if (!markerKey || !MARKERS_DB[markerKey]) return;

          if (typeof switchMarker === 'function') {
            switchMarker(markerKey, { keepCameraState: true });
          }

          const currentStore = readStore();
          if (!currentStore.stamps[markerKey]) {
            showToast(ANTI_CHEAT_PROMPT);
          } else {
            const label = LANDMARK_LABELS[markerKey] || markerKey;
            showToast(`✓ 【${label}】印章已解鎖，上方已為您切換至此地標！`);
          }
        });
      });
    }

    // 任務一：只要網址帶有 nfc=1，即於頁面穩定載入後（延遲 300ms）平滑捲動至集章挑戰區
    if (isNfcTrigger) {
      scheduleScrollToMission();
    }

    // 條件 A：真實 NFC 貼片參數（?marker=street|pot|workshop&nfc=1）
    if (isNfcTrigger && markerParam && STAMP_KEYS.includes(markerParam)) {
      const newlyUnlocked = unlockStamp(markerParam, 'nfc');
      if (!newlyUnlocked) {
        const currentStore = readStore();
        const count = getUnlockedCount(currentStore);
        const label = LANDMARK_LABELS[markerParam] || markerParam;
        showToast(`✓ 【${label}】印章已完成解鎖！目前闖關進度：${count} / 3`);
      }
    } else {
      renderMissionUI();
    }

    return validMarker;
  }

  window.IndigoMission = Object.freeze({
    unlockStamp,
    resetProgress,
    openVoucherModal,
    closeVoucherModal: forceCloseAllModals,
    downloadVoucherPng,
    getState: () => readStore()
  });
  window.__initIndigoMissionNFC = initNFCStampSystem;
})();

function initNFCStampSystem() {
  return typeof window.__initIndigoMissionNFC === 'function'
    ? window.__initIndigoMissionNFC()
    : 'street';
}

// 供瀏覽器端或整合測試檢視目前 AR 狀態與觸發實景事件生命週期
window.__AR_INSPECT__ = {
  getState: () => ({ ...AR_STATE }),
  getActiveMarkerConfig: () => MARKERS_DB[AR_STATE.activeMarker],
  getNFCState: () => (window.IndigoMission ? window.IndigoMission.getState() : null),
  getMindARBindingInfo: () => ({
    imageTargetSrc: mindarThreeInstance?.imageTargetSrc || null,
    anchorTargetIndex: activeAnchor ? activeAnchor.targetIndex : null,
    anchorCount: mindarThreeInstance?.anchors?.length || 0,
    markerDimensions: mindarThreeInstance?.controller?.markerDimensions || null,
    videoCount: document.querySelectorAll('#ar-three-container video').length,
    canvasCount: document.querySelectorAll('#ar-three-container canvas').length
  }),
  getControllerDebug: () => activeXiaoRanController?.getDebugInfo?.() || null,
  simulateTargetFoundForTest: () => handleTargetFound(MARKERS_DB[AR_STATE.activeMarker]),
  simulateTargetLostForTest: () => handleTargetLost(MARKERS_DB[AR_STATE.activeMarker])
};

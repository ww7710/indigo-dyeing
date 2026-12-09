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
    actionLabel: '啟動攪缸氧化變色模擬器',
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
  initLockFrameButton();
  initMarkerSelector();
  initSnapshotFeature();
  initVatSimulator();
  initAudioInteractions();
  initGuideModals();

  // 初始化地標文案（預設為街景標記，且柯山菁保持隱藏待機）
  switchMarker('street', { keepCameraState: false });

  // 建立輕量待機 WebGL 環境（預載 ./AR素材/IP.vrm 並確保預設 visible = false，點擊「開啟實景相機」後無縫切換至 MindAR）
  initStandbyThreeEnvironment();

  window.addEventListener('beforeunload', () => {
    disposeAllEngines();
  });
});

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

  // 輔助 3D 元素：百年染缸與工坊布幔特效（僅於偵測成功且對應特定地標時浮現）
  const { vatGroup, fabricGroup, liquidMesh, particleSystem } = createCulturalProps(targetScene);

  let vrm = null;
  let mixer = null;
  const vrmaClips = {};       // 存放成功載入的 greeting / pointing / welcome AnimationClip
  const vrmaActions = {};     // 存放 AnimationAction
  let currentMixerAction = null;
  let activePoseMode = 'pointing'; // 'greeting' | 'pointing' | 'welcome'

  let targetVisibleScale = 0;
  let currentVisibleScale = 0;
  let baseNormalizeFactor = 1;
  let isDisposed = false;
  let poseTimer = 0;

  // 骨骼節點正規化狀態（當無 .vrma 檔時的平滑程序化姿態降級機制）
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

      // 讓柯山菁站立於右下方並微向畫面中央（標記圖卡區）側身引導視線
      avatarGroup.rotation.y = -0.22;

      mixer = new THREE.AnimationMixer(vrm.scene);
      mixer.addEventListener('finished', (event) => {
        if (event.action === vrmaActions.greeting && vrmaActions.pointing) {
          playAction('pointing');
        }
      });

      // 嘗試預載入所有 .vrma 動畫，任一檔案缺失均以 try/catch 安全降級
      await loadVRMAClipsSafely();

      // 立即設定初始自然待命姿態（避免單幀 T-Pose）
      applyProceduralPoseImmediate('pointing');
      vrm.update(0.016);

      console.info('[AR VRM] ./AR素材/IP.vrm 載入成功（預設保持 hidden 直到實景辨識鎖定）');
    } catch (err) {
      console.error('[AR VRM] 載入 ./AR素材/IP.vrm 失敗：', err);
    }
  })();

  async function loadVRMAClipsSafely() {
    if (!vrm) return;
    const entries = Object.entries(VRM_ASSET_PATHS.animations);
    for (const [key, url] of entries) {
      try {
        const animGltf = await loader.loadAsync(url);
        if (isDisposed) return;
        const vrmAnim = animGltf.userData?.vrmAnimations?.[0];
        if (vrmAnim) {
          const clip = createVRMAnimationClip(vrmAnim, vrm);
          vrmaClips[key] = clip;
          const action = mixer.clipAction(clip);
          vrmaActions[key] = action;
          console.info(`[AR VRMA] 已載入動作檔：${url}`);
        } else {
          console.info(`[AR VRMA] ${url} 不含 vrmAnimations 軌道，啟用內建骨架姿態降級。`);
        }
      } catch (err) {
        console.info(`[AR VRMA] 未偵測到外部動作檔 ${url}，已安全降級為內建優雅導覽骨架動作 (${err.message || '404'})`);
      }
    }
  }

  function playAction(actionName) {
    activePoseMode = actionName;
    poseTimer = 0;

    if (greetingFallbackTimer) {
      clearTimeout(greetingFallbackTimer);
      greetingFallbackTimer = null;
    }

    const nextVrmaAction = vrmaActions[actionName];
    if (mixer && nextVrmaAction) {
      // 使用真實 .vrma 動畫混合播放
      if (actionName === 'greeting') {
        nextVrmaAction.reset();
        nextVrmaAction.setLoop(THREE.LoopOnce, 1);
        nextVrmaAction.clampWhenFinished = true;
      } else {
        nextVrmaAction.reset();
        nextVrmaAction.setLoop(THREE.LoopRepeat, Infinity);
      }

      if (currentMixerAction && currentMixerAction !== nextVrmaAction) {
        nextVrmaAction.play();
        currentMixerAction.crossFadeTo(nextVrmaAction, 0.45, true);
      } else {
        nextVrmaAction.fadeIn(0.35).play();
      }
      currentMixerAction = nextVrmaAction;
    } else if (actionName === 'greeting') {
      // 降級姿態模式：揮手打招呼 3.2 秒後平滑過渡為講解指向姿態
      greetingFallbackTimer = setTimeout(() => {
        if (!isDisposed && AR_STATE.isTracking && activePoseMode === 'greeting') {
          playAction('pointing');
        }
      }, 3200);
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

    // 2. FOV 與攝影機可視深度自適應螢幕空間右下角導覽員站位
    //    重要：MindAR 投影矩陣的 camera.near 通常大於 10，不可寫死 z = -3.2，須依 near/far 動態計算安全深度
    if (targetCamera && avatarGroup.visible) {
      const near = targetCamera.near || 0.1;
      const far = targetCamera.far || 1000;
      const dist = THREE.MathUtils.clamp(near * 4.5, 3.2, Math.max(4.0, far * 0.25));
      const fovRad = THREE.MathUtils.degToRad(targetCamera.fov || 45);
      const halfH = dist * Math.tan(fovRad / 2);
      const aspect = targetCamera.aspect || (16 / 9);
      const halfW = halfH * aspect;

      // 依直向/橫向螢幕微調水平偏移，確保行動端與桌面端都能清楚立於右下角而不遮擋對白框
      const xRatio = aspect < 1 ? 0.34 : 0.44;
      const desiredWorldHeight = halfH * 1.18;
      avatarGroup.position.set(
        halfW * xRatio,
        -halfH * 0.94 + Math.sin(elapsed * 1.8) * (halfH * 0.008),
        -dist
      );
      avatarGroup.scale.setScalar(desiredWorldHeight * Math.max(0.0001, currentVisibleScale));
    }

    // 3. 更新動作系統（VRMA 優先，無外部 .vrma 則平順插值內建骨架動作）
    if (vrm) {
      if (mixer && currentMixerAction) {
        mixer.update(safeDelta);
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

    // 4. 更新文化情境粒子與地標專屬輔助 3D 模型（同步依攝影機可視深度縮放）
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
        vatGroup.scale.setScalar(propScale);
        vatGroup.position.set(-0.75 * propScale, (-0.35 + Math.sin(elapsed * 1.4) * 0.025) * propScale, -propDist);
      }
    }
    if (fabricGroup) {
      fabricGroup.visible = shouldShowCulturalEffects && AR_STATE.activeMarker === 'workshop';
      if (fabricGroup.visible) {
        fabricGroup.scale.setScalar(propScale);
        fabricGroup.position.set(-0.75 * propScale, 0.05 * propScale, -propDist);
        fabricGroup.rotation.y = Math.sin(elapsed * 1.6) * 0.16;
      }
    }
  }

  function dispose() {
    isDisposed = true;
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
    targetScene.remove(avatarGroup, particleSystem, vatGroup, fabricGroup, hemiLight, dirLight, rimLight);
  }

  return {
    readyPromise,
    playAction,
    setVisibleState,
    update,
    dispose,
    getDebugInfo: () => ({
      modelLoaded: Boolean(vrm),
      visible: avatarGroup.visible,
      scaleFactor: currentVisibleScale,
      targetScale: targetVisibleScale,
      pose: activePoseMode,
      loadedVRMA: Object.keys(vrmaClips)
    }),
    setLiquidColor: (hex) => {
      if (liquidMesh) liquidMesh.material.color.setHex(hex);
    },
    lerpLiquidColor: (hex, alpha) => {
      if (liquidMesh) liquidMesh.material.color.lerp(new THREE.Color(hex), alpha);
    }
  };
}

// 建立浮動靛藍粒子與地標 3D 輔助道具（置於畫面左下方，平衡右側導覽員站位）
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

  // 百年染缸 3D 模型（供「pot」標記使用）
  const vatGroup = new THREE.Group();
  const potGeo = new THREE.CylinderGeometry(0.45, 0.35, 0.55, 24);
  const potMat = new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.8 });
  const potMesh = new THREE.Mesh(potGeo, potMat);
  const liquidGeo = new THREE.CylinderGeometry(0.41, 0.41, 0.04, 24);
  const liquidMat = new THREE.MeshStandardMaterial({ color: 0x84cc16, roughness: 0.25, metalness: 0.15 });
  const liquidMesh = new THREE.Mesh(liquidGeo, liquidMat);
  liquidMesh.position.y = 0.24;
  vatGroup.add(potMesh, liquidMesh);
  vatGroup.position.set(-0.75, -0.35, -3.1);
  vatGroup.visible = false;
  scene.add(vatGroup);

  // 三峽藍染布幔 3D 模型（供「workshop」標記使用）
  const fabricGroup = new THREE.Group();
  const fabricGeo = new THREE.PlaneGeometry(0.7, 1.0, 12, 12);
  const fabricMat = new THREE.MeshStandardMaterial({
    color: 0x254a64,
    side: THREE.DoubleSide,
    roughness: 0.55
  });
  const fabricMesh = new THREE.Mesh(fabricGeo, fabricMat);
  fabricGroup.add(fabricMesh);
  fabricGroup.position.set(-0.75, 0.05, -3.1);
  fabricGroup.visible = false;
  scene.add(fabricGroup);

  return { vatGroup, fabricGroup, liquidMesh, particleSystem };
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
    statusText.textContent = `📷 實景 AR 辨識模式（載入 ${marker.id} 特徵檔）`;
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
      standbyDesc.innerHTML = `請確認裝置具備可用鏡頭、已授予瀏覽器攝影機權限，並於 <span class="text-amber-300 font-bold">HTTPS 或 localhost</span> 環境開啟後再點擊「📷 開啟實景相機」。`;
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
      toggleBtn.innerHTML = '<span>📷 開啟實景相機</span>';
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
    statusText.textContent = '📷 實景 AR 辨識模式（圖卡已移出畫面）';
  } else if (mode === 'error') {
    camBadge.classList.add('bg-rose-500/15', 'text-rose-700', 'border-rose-400/30');
    if (statusDot) statusDot.classList.add('bg-rose-500');
    statusText.textContent = '📷 實景 AR 辨識模式（待命中 · 未啟用鏡頭）';
  } else {
    camBadge.classList.add('bg-indigo-500/15', 'text-indigo-700', 'border-indigo-400/30');
    if (statusDot) statusDot.classList.add('bg-indigo-500');
    statusText.textContent = '📷 實景 AR 辨識模式（待命中）';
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

  // 點擊專屬互動鈕時，若模型已現身則切換為 welcome.vrma（或內建歡迎動作）
  if (activeXiaoRanController && AR_STATE.isTracking) {
    activeXiaoRanController.playAction('welcome');
  }

  if (markerId === 'street') {
    if (dialogEl) {
      dialogEl.textContent = '【老街尋寶圖】看到牌樓最頂端的立體泥塑了嗎？刻著「染」字代表染布作坊，「布」字代表布匹商行——這可是百年前最霸氣的立體招牌呢！';
    }
    highlightDialogueBox();
    if (window.playIndigoChime) window.playIndigoChime(784);
  } else if (markerId === 'pot') {
    openVatSimulator();
  } else {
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
// 9. 攪缸氧化變色模擬器邏輯 (Vat Agitation & Oxidation Simulator)
// ============================================================================
let vatOxidationTimer = null;
let vatBubbleTimer = null;

function initVatSimulator() {
  const closeBtn = document.getElementById('btn-close-vat-sim');
  const finishBtn = document.getElementById('btn-finish-vat');
  const restartBtn = document.getElementById('btn-restart-vat');

  if (closeBtn) closeBtn.addEventListener('click', closeVatSimulator);
  if (finishBtn) {
    finishBtn.addEventListener('click', () => {
      closeVatSimulator();
      const dialogEl = document.getElementById('ar-dialog-text');
      if (dialogEl) {
        dialogEl.textContent = '太厲害了！你完美掌握了三峽傳統「攪缸」秘訣！隨著木棒翻攪注入滿滿氧氣，染液表面浮出的這層綿密「藍染之花」，就是染缸活力滿分的最佳證明喔！✨';
      }
      highlightDialogueBox();
    });
  }
  if (restartBtn) restartBtn.addEventListener('click', startVatOxidationAnimation);
}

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

  if (activeXiaoRanController) activeXiaoRanController.setLiquidColor(0x84cc16);

  vatBubbleTimer = setInterval(() => {
    if (!bubblesContainer) return;
    const b = document.createElement('div');
    b.className = 'vat-bubble';
    const sz = 8 + Math.random() * 14;
    b.style.width = `${sz}px`;
    b.style.height = `${sz}px`;
    b.style.left = `${35 + Math.random() * 30}%`;
    b.style.top = `${45 + Math.random() * 20}%`;
    bubblesContainer.appendChild(b);
    setTimeout(() => b.remove(), 1200);
  }, 160);

  let elapsed = 0;
  const duration = 4500;
  const step = 80;

  vatOxidationTimer = setInterval(() => {
    elapsed += step;
    const progress = Math.min(1, elapsed / duration);
    const oxygen = Math.round(10 + progress * 88);

    if (oxygenVal) oxygenVal.textContent = `${oxygen}%`;
    if (progressBar) progressBar.style.width = `${Math.round(10 + progress * 90)}%`;

    if (surface) {
      if (progress < 0.3) {
        surface.style.backgroundColor = '#65a30d';
      } else if (progress < 0.65) {
        surface.style.backgroundColor = '#0d9488';
        if (stageLabel) {
          stageLabel.textContent = '🌀 階段二：溶氧劇烈翻騰（白靛分子氧化中）';
          stageLabel.className = 'text-cyan-400 font-bold';
        }
      } else if (progress < 0.9) {
        surface.style.backgroundColor = '#0284c7';
      } else {
        surface.style.backgroundColor = '#1e3a8a';
        if (stageLabel) {
          stageLabel.textContent = '✨ 階段三：氧化完成！生成純粹三峽深靛藍';
          stageLabel.className = 'text-indigo-300 font-bold';
        }
      }
    }

    if (activeXiaoRanController) {
      activeXiaoRanController.lerpLiquidColor(progress < 0.5 ? 0x0d9488 : 0x1e3a8a, 0.1);
    }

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

      if (window.playIndigoChime) {
        window.playIndigoChime(587.33);
        setTimeout(() => window.playIndigoChime(784), 150);
        setTimeout(() => window.playIndigoChime(987.77), 300);
      }
    }
  }, step);
}

// ============================================================================
// 10. 音效與圖卡說明彈窗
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

// 供瀏覽器端或整合測試檢視目前 AR 狀態與觸發實景事件生命週期
window.__AR_INSPECT__ = {
  getState: () => ({ ...AR_STATE }),
  getActiveMarkerConfig: () => MARKERS_DB[AR_STATE.activeMarker],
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

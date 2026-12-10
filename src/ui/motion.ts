// 暗房全局动效物理参数（对齐 UI 库 beui/lib/ease.ts，Telegram 级阻尼流畅手感，无过冲抖动）
export const EASE_OUT = [0.16, 1, 0.3, 1] as const;
export const EASE_DRAWER = [0.32, 0.72, 0, 1] as const;

/** 共享布局滑动胶囊（左栏菜单切换、分段器、Tab 选中指示条） */
export const SPRING_LAYOUT = {
  type: 'spring' as const,
  stiffness: 380,
  damping: 34,
  mass: 0.6,
};

/** 按压反馈（按钮、卡片、图标按钮） */
export const SPRING_PRESS = {
  type: 'spring' as const,
  stiffness: 500,
  damping: 30,
  mass: 0.6,
};

/** 图标旋转 / 状态切换（文件树展开箭头、勾选图标、切换内容） */
export const SPRING_SWAP = {
  type: 'spring' as const,
  stiffness: 460,
  damping: 30,
  mass: 0.55,
};

/** 浮层与面板进出（弹窗、浮条、底部操作栏） */
export const SPRING_PANEL = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 38,
  mass: 0.5,
};

/** 页面切换微过渡（轻快干净，160ms 内落位不拖泥带水） */
export const PAGE_TRANSITION = {
  duration: 0.17,
  ease: EASE_OUT,
};

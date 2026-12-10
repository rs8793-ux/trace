import { ICONS, ICONS_STRONG, type IconName } from './icons';

/** 圆团图标。strong 用在主按钮上（线宽 2.6），filled 只表示已选中、已固定、已收藏 */
export function Icon({ name, className = '', strong, filled }: { name: IconName; className?: string; strong?: boolean; filled?: boolean }) {
  return (
    <svg className={`icon ${filled ? 'filled' : ''} ${className}`} viewBox="0 0 24 24" aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: (strong ? ICONS_STRONG : ICONS)[name] }} />
  );
}

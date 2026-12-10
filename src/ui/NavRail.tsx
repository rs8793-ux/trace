import { Tabs } from '@base-ui/react/tabs';
import { AnimatePresence, motion } from 'motion/react';
import type React from 'react';
import { createContext, useContext, useId } from 'react';
import { Icon } from './Icon';
import type { IconName } from './icons';
import { EASE_OUT, SPRING_LAYOUT, SPRING_PRESS, SPRING_SWAP } from './motion';

interface NavRailContextValue {
  activeValue: string;
  pillLayoutId: string;
}

const NavRailContext = createContext<NavRailContextValue>({
  activeValue: '',
  pillLayoutId: 'nav-pill',
});

/**
 * 侧栏垂直导航原语：基于 @base-ui/react/tabs（orientation="vertical"）。
 * 由 Base UI 底层保证全栏单一激活态（data-active / aria-selected="true"）与上下方向键漫游焦点，
 * 由 motion layoutId 驱动跨分组与跨目录树的 Telegram 阻尼滑动胶囊。
 */
export function NavRail({
  value,
  onValueChange,
  ariaLabel,
  className = '',
  header,
  footer,
  children,
}: {
  value: string;
  onValueChange: (nextValue: string) => void;
  ariaLabel: string;
  className?: string;
  header?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  const uid = useId();
  const pillLayoutId = `ui-nav-pill-${uid}`;

  return (
    <NavRailContext.Provider value={{ activeValue: value, pillLayoutId }}>
      <aside className={className} aria-label={ariaLabel}>
        {header}
        <Tabs.Root
          orientation="vertical"
          value={value || null}
          onValueChange={val => {
            if (typeof val === 'string') onValueChange(val);
          }}
          className="ui-nav-root"
        >
          <Tabs.List activateOnFocus={false} loopFocus className="ui-nav-list">
            {children}
            {footer}
          </Tabs.List>
        </Tabs.Root>
      </aside>
    </NavRailContext.Provider>
  );
}

export function NavGroup({
  title,
  ariaLabel,
  className = '',
  children,
}: {
  title?: string;
  ariaLabel?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={['ui-nav-group', className].filter(Boolean).join(' ')}
      role={ariaLabel ? 'group' : undefined}
      aria-label={ariaLabel}
    >
      {title && <h3 className="ui-nav-heading">{title}</h3>}
      {children}
    </div>
  );
}

export function NavItem({
  value,
  icon,
  iconSize = 'md',
  label,
  meta,
  indent = 0,
  title,
  className = '',
  onSelect,
}: {
  value: string;
  icon?: IconName;
  iconSize?: 'sm' | 'md';
  label: string;
  meta?: React.ReactNode;
  indent?: number;
  title?: string;
  className?: string;
  onSelect?: () => void;
}) {
  const { activeValue, pillLayoutId } = useContext(NavRailContext);
  const active = activeValue === value;

  return (
    <Tabs.Tab
      value={value}
      title={title}
      onClick={onSelect}
      className={['ui-nav-item', className].filter(Boolean).join(' ')}
      style={indent > 0 ? { paddingLeft: 10 + indent } : undefined}
      render={props => (
        <motion.button
          {...(props as any)}
          type="button"
          whileTap={{ scale: 0.98 }}
          transition={SPRING_PRESS}
        />
      )}
    >
      {active && (
        <motion.span
          layoutId={pillLayoutId}
          className="ui-nav-pill"
          aria-hidden="true"
          transition={SPRING_LAYOUT}
        />
      )}
      {icon && <Icon name={icon} className={iconSize === 'sm' ? 'sm' : undefined} />}
      <span className="ui-nav-label">{label}</span>
      {meta}
    </Tabs.Tab>
  );
}

export function NavTreeBranch({
  value,
  icon = 'folder',
  label,
  meta,
  depth = 0,
  title,
  expanded,
  hasChildren,
  expandLabel,
  collapseLabel,
  onSelect,
  onToggleExpand,
  children,
}: {
  value: string;
  icon?: IconName;
  label: string;
  meta?: React.ReactNode;
  depth?: number;
  title?: string;
  expanded: boolean;
  hasChildren: boolean;
  expandLabel: string;
  collapseLabel: string;
  onSelect: () => void;
  onToggleExpand: () => void;
  children?: React.ReactNode;
}) {
  return (
    <div className="ft-branch">
      <div className={`ui-tree-row ${hasChildren ? 'ui-tree-row--expandable' : ''}`}>
        <NavItem
          value={value}
          icon={icon}
          iconSize="sm"
          label={label}
          meta={meta}
          indent={depth * 14}
          title={title}
          className="ui-tree-item"
          onSelect={onSelect}
        />
        {hasChildren && (
          <motion.button
            type="button"
            className="ui-tree-chev"
            aria-label={expanded ? collapseLabel : expandLabel}
            aria-expanded={expanded}
            whileTap={{ scale: 0.88 }}
            transition={SPRING_PRESS}
            onClick={e => {
              e.stopPropagation();
              onToggleExpand();
            }}
          >
            <motion.span
              className="ui-tree-chev-ico"
              animate={{ rotate: expanded ? 90 : 0 }}
              transition={SPRING_SWAP}
            >
              <Icon name="chevron" className="xs" />
            </motion.span>
          </motion.button>
        )}
      </div>
      <AnimatePresence initial={false}>
        {hasChildren && expanded && (
          <motion.div
            className="ui-tree-children"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: EASE_OUT }}
          >
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

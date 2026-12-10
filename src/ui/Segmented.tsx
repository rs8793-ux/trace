import { Tabs } from '@base-ui/react/tabs';
import { motion } from 'motion/react';
import { useId } from 'react';
import { SPRING_LAYOUT, SPRING_PRESS } from './motion';

/**
 * 分段切换原语：基于 @base-ui/react/tabs（水平单选 + 左右方向键切换）与 motion layoutId 共享布局弹簧。
 * 外圆角 10px = 内圆角 7px + 内边距 3px 同心嵌套。
 */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  small,
  label,
}: {
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
  small?: boolean;
  label: string;
}) {
  const uid = useId();
  return (
    <Tabs.Root
      orientation="horizontal"
      value={value}
      onValueChange={val => {
        if (typeof val === 'string') onChange(val as T);
      }}
      className={`ui-seg ${small ? 'ui-seg--sm' : ''}`}
    >
      <Tabs.List activateOnFocus loopFocus aria-label={label} className="ui-seg-list">
        {options.map(([v, t]) => {
          const active = v === value;
          return (
            <Tabs.Tab
              key={v}
              value={v}
              className="ui-seg-tab"
              render={props => (
                <motion.button
                  {...(props as any)}
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  transition={SPRING_PRESS}
                />
              )}
            >
              {active && (
                <motion.span
                  layoutId={`seg-thumb-${uid}`}
                  className="ui-seg-thumb"
                  aria-hidden="true"
                  transition={SPRING_LAYOUT}
                />
              )}
              <span className="ui-seg-label">{t}</span>
            </Tabs.Tab>
          );
        })}
      </Tabs.List>
    </Tabs.Root>
  );
}

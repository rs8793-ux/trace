import { Button as BaseButton } from '@base-ui/react/button';
import { motion } from 'motion/react';
import type React from 'react';
import { forwardRef, useEffect, useState } from 'react';
import { Icon } from './Icon';
import type { IconName } from './icons';
import { SPRING_PRESS } from './motion';

export type ButtonVariant = 'primary' | 'ghost' | 'danger' | 'danger-solid' | 'link';
export type ButtonSize = 'sm' | 'md' | 'icon';

export interface ButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'color'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: IconName;
  iconClassName?: string;
  busy?: boolean;
  busyLabel?: string;
}

/**
 * 标准按钮原语：基于 @base-ui/react/button 薄封装。
 * 语义变体内部锁死前景色与背景色配对（尤其是 danger-solid 强制红底白字），调用方无法拆开混搭颜色。
 */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'ghost',
    size = 'md',
    icon,
    iconClassName,
    busy = false,
    busyLabel,
    disabled,
    className = '',
    children,
    style,
    ...rest
  },
  ref,
) {
  const isDisabled = Boolean(disabled || busy);
  const strongIcon = variant === 'primary' || variant === 'danger-solid';
  const classes = [
    'ui-btn',
    `ui-btn--${variant}`,
    size !== 'md' ? `ui-btn--${size}` : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <BaseButton
      ref={ref}
      type="button"
      disabled={isDisabled}
      className={classes}
      style={style}
      {...rest}
      render={props => (
        <motion.button
          {...(props as any)}
          whileTap={isDisabled ? undefined : { scale: size === 'icon' ? 0.94 : 0.97 }}
          transition={SPRING_PRESS}
        />
      )}
    >
      {icon && (
        <Icon
          name={icon}
          strong={strongIcon}
          className={[size === 'sm' ? 'xs' : 'sm', iconClassName].filter(Boolean).join(' ')}
        />
      )}
      {busy && busyLabel ? busyLabel : children}
    </BaseButton>
  );
});

export interface DangerConfirmButtonProps
  extends Omit<ButtonProps, 'variant' | 'onClick' | 'children'> {
  label: string;
  confirmLabel: string;
  unarmedVariant?: 'danger' | 'ghost';
  resetMs?: number;
  onConfirm: () => void | Promise<void>;
}

/**
 * 原位两段式危险确认按钮：
 * 第 1 次点击进入实心红底白字确认态，并锁定最小宽度防止相邻按钮位移误点；
 * 第 2 次点击执行操作；超时或按 Esc 自动退回初始态。
 */
export function DangerConfirmButton({
  label,
  confirmLabel,
  unarmedVariant = 'danger',
  resetMs = 3200,
  busy = false,
  busyLabel,
  disabled,
  style,
  onConfirm,
  ...rest
}: DangerConfirmButtonProps) {
  const [armed, setArmed] = useState(false);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (!armed) return;
    const timer = window.setTimeout(() => setArmed(false), resetMs);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setArmed(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [armed, resetMs]);

  const isBusy = busy || running;
  const activeSlot: 'idle' | 'confirm' | 'busy' =
    isBusy && busyLabel ? 'busy' : armed ? 'confirm' : 'idle';

  const handleClick = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (isBusy || disabled) return;
    if (!armed) {
      setArmed(true);
      return;
    }
    setArmed(false);
    setRunning(true);
    try {
      await onConfirm();
    } finally {
      setRunning(false);
    }
  };

  return (
    <Button
      variant={armed ? 'danger-solid' : unarmedVariant}
      busy={isBusy}
      disabled={disabled}
      data-armed={armed ? '' : undefined}
      style={style}
      onClick={handleClick}
      {...rest}
    >
      <span className="ui-btn-label-stack">
        <span
          data-hidden={activeSlot !== 'idle' ? '' : undefined}
          aria-hidden={activeSlot !== 'idle' || undefined}
        >
          {label}
        </span>
        <span
          data-hidden={activeSlot !== 'confirm' ? '' : undefined}
          aria-hidden={activeSlot !== 'confirm' || undefined}
        >
          {confirmLabel}
        </span>
        {busyLabel && (
          <span
            data-hidden={activeSlot !== 'busy' ? '' : undefined}
            aria-hidden={activeSlot !== 'busy' || undefined}
          >
            {busyLabel}
          </span>
        )}
      </span>
    </Button>
  );
}

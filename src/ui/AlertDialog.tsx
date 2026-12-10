// 危险操作二次确认原语：基于 @base-ui/react/alert-dialog + Button 原语封装。
// 禁用点遮罩误关闭，托管焦点陷阱与分层 Esc 栈；危险按钮使用锁死红底白字配对的 Button variant="danger-solid"。
import { AlertDialog as BaseAlert } from '@base-ui/react/alert-dialog';
import type React from 'react';
import { COPY } from '../copy';
import { Button } from './Button';

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel = COPY.dialog.cancel,
  danger = true,
  busy = false,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void | Promise<void>;
}) {
  return (
    <BaseAlert.Root open={open} onOpenChange={onOpenChange}>
      <BaseAlert.Portal>
        <BaseAlert.Backdrop className="dlg-backdrop modal alert-dlg-bd" />
        <BaseAlert.Viewport className="dlg-viewport modal alert-dlg-vp">
          <BaseAlert.Popup className="dlg-popup modal alert-dlg">
            <BaseAlert.Title className="alert-dlg-title">{title}</BaseAlert.Title>
            <BaseAlert.Description className="alert-dlg-desc">{description}</BaseAlert.Description>
            <div className="alert-dlg-foot">
              <BaseAlert.Close
                disabled={busy}
                render={props => <Button {...(props as any)} variant="ghost" />}
              >
                {cancelLabel}
              </BaseAlert.Close>
              <Button
                variant={danger ? 'danger-solid' : 'primary'}
                busy={busy}
                busyLabel={COPY.dialog.busy}
                onClick={() => void onConfirm()}
              >
                {confirmLabel}
              </Button>
            </div>
          </BaseAlert.Popup>
        </BaseAlert.Viewport>
      </BaseAlert.Portal>
    </BaseAlert.Root>
  );
}

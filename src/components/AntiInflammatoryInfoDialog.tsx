import { FilterDialog } from './FilterDialog.tsx';
import { Icon } from './Icon.tsx';

export interface AntiInflammatoryInfoDialogProps {
  readonly open: boolean;
  readonly title: string;
  readonly disclaimer: string;
  readonly recommended: string;
  readonly avoid: string;
  readonly closeLabel: string;
  readonly onClose: () => void;
}

/**
 * Portaled, focus-trapped dialog behind the info icon stating that the
 * anti-inflammatory classification is general guidance only and does not
 * replace a doctor or nutritionist.
 */
export function AntiInflammatoryInfoDialog({
  open,
  title,
  disclaimer,
  recommended,
  avoid,
  closeLabel,
  onClose,
}: AntiInflammatoryInfoDialogProps) {
  return (
    <FilterDialog
      open={open}
      title={title}
      titleId="ai-info-dialog-title"
      closeLabel={closeLabel}
      testId="ai-info-dialog"
      onClose={onClose}
    >
      <div className="edo-stack">
        <div className="edo-banner edo-banner-warn" data-testid="ai-info-disclaimer">
          <Icon name="info" size="sm" />
          <div className="edo-grow">
            <span>{disclaimer}</span>
          </div>
        </div>
        <p className="edo-sub">{recommended}</p>
        <p className="edo-sub">{avoid}</p>
      </div>
    </FilterDialog>
  );
}

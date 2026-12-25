import type {
  AntiInflammatoryStatus,
  RecipeId,
  RecipePhoto,
} from '../domain/index.ts';
import { AntiInflammatoryBadge } from './AntiInflammatoryBadge.tsx';
import { Icon } from './Icon.tsx';
import { SaveButton } from './SaveButton.tsx';
import { Stars } from './Stars.tsx';

export type RecipePaletteTone = 'c1' | 'c2' | 'c3' | 'c4' | 'c5' | 'c6';

export interface RecipeCardAntiInflammatory {
  readonly status: AntiInflammatoryStatus;
  readonly label: string;
  readonly ariaLabel: string;
}

export interface RecipeCardProps {
  id: RecipeId;
  title: string;
  mealLabel: string;
  cuisineLabel: string;
  kcalLabel: string;
  minutesLabel: string;
  proteinLabel: string;
  imageLabel: string;
  photo?: RecipePhoto | null;
  openLabel: string;
  topLabel?: string;
  antiInflammatory?: RecipeCardAntiInflammatory;
  featured?: boolean;
  tone: RecipePaletteTone;
  rating: number | null;
  saved: boolean;
  ratingGroupLabel: string;
  starLabel: (stars: number) => string;
  saveLabel: string;
  unsaveLabel: string;
  addToListLabel?: string;
  addToPlanLabel?: string;
  shareLabel?: string;
  shareCaption?: string;
  shareCaptionChanged?: boolean;
  onOpen: (id: RecipeId) => void;
  onRate: (id: RecipeId, stars: number | null) => void;
  onToggleSave: (id: RecipeId) => void;
  onAddToList?: (id: RecipeId) => void;
  onAddToPlan?: (id: RecipeId) => void;
  onShare?: (id: RecipeId) => void;
}

/**
 * Rezept-Kachel im Prototyp-Stil (`featured` als grosse Top-Karte 16:9 max. 180 px, sonst kompakt `.recipe.sm`).
 * Zeigt lokal gebündeltes WebP-Foto (`loading="lazy"`, feste Masse gegen Layout Shift) oder den neutralen Platzhalter.
 * Keine verschachtelten `<button>`-Elemente: Öffnen, Merken, Sterne und der E11-Top-Karten-Knopf bleiben getrennte Kontrollen.
 */
export function RecipeCard({
  id,
  title,
  mealLabel,
  cuisineLabel,
  kcalLabel,
  minutesLabel,
  proteinLabel,
  imageLabel,
  photo,
  openLabel,
  topLabel,
  antiInflammatory,
  featured = false,
  tone,
  rating,
  saved,
  ratingGroupLabel,
  starLabel,
  saveLabel,
  unsaveLabel,
  addToListLabel,
  addToPlanLabel,
  shareLabel,
  shareCaption,
  shareCaptionChanged = false,
  onOpen,
  onRate,
  onToggleSave,
  onAddToList,
  onAddToPlan,
  onShare,
}: RecipeCardProps) {
  const hasPhoto = photo !== null && photo !== undefined;

  if (featured) {
    return (
      <article
        className="edo-card edo-hcard edo-recipe edo-recipe-feat"
        data-testid={`recipe-card-${id}`}
      >
        <button
          type="button"
          className={
            hasPhoto
              ? 'edo-rimg edo-rimg-has-photo edo-recipe-hero-btn'
              : `edo-rimg edo-rimg-ph edo-rimg-${tone} edo-recipe-hero-btn`
          }
          aria-label={openLabel}
          onClick={() => onOpen(id)}
        >
          {hasPhoto ? (
            <img
              src={photo.src}
              alt={title}
              width={photo.width}
              height={photo.height}
              loading="lazy"
              decoding="async"
            />
          ) : (
            <span
              className="edo-rimg-placeholder"
              role="img"
              aria-label={imageLabel}
            >
              <Icon name="leaf" size="lg" />
            </span>
          )}
          <span className="edo-cui">{cuisineLabel}</span>
        </button>

        <div className="edo-hcard-body edo-stack">
          <div className="edo-row edo-row-top edo-row-between">
            <button
              type="button"
              className="edo-recipe-title-btn edo-grow"
              onClick={() => onOpen(id)}
            >
              <h2>{title}</h2>
            </button>
            <SaveButton
              saved={saved}
              onToggle={() => onToggleSave(id)}
              saveLabel={saveLabel}
              unsaveLabel={unsaveLabel}
            />
            {onShare && shareLabel ? (
              <button
                type="button"
                className="edo-share-iconbtn"
                aria-label={shareLabel}
                data-testid={`share-recipe-${id}`}
                onClick={() => onShare(id)}
              >
                <Icon name="link" size="sm" />
              </button>
            ) : null}
          </div>

          <div className="edo-row edo-row-between edo-ai-card-row">
            <div className="edo-ai-badges-wrap">
              {topLabel ? <span className="edo-chip">{topLabel}</span> : null}
              {antiInflammatory ? (
                <AntiInflammatoryBadge
                  status={antiInflammatory.status}
                  label={antiInflammatory.label}
                  ariaLabel={antiInflammatory.ariaLabel}
                  testId={`ai-badge-${id}`}
                />
              ) : null}
            </div>
            <Stars
              rating={rating}
              onRate={(stars) => onRate(id, stars)}
              groupLabel={ratingGroupLabel}
              starLabel={starLabel}
            />
          </div>

          <div className="edo-recipe-meta">
            <span>
              <Icon name="flame" size="sm" />
              {kcalLabel}
            </span>
            <span>
              <Icon name="clock" size="sm" />
              {minutesLabel}
            </span>
            <span>{proteinLabel}</span>
          </div>

          {addToListLabel && onAddToList ? (
            <button
              type="button"
              className="edo-btn edo-btn-secondary"
              data-addlist={id}
              data-testid="top-card-add-to-list-btn"
              onClick={() => onAddToList(id)}
            >
              <Icon name="cart" size="sm" />
              <span>{addToListLabel}</span>
            </button>
          ) : null}
          {addToPlanLabel && onAddToPlan ? (
            <button
              type="button"
              className="edo-btn edo-btn-secondary edo-recipe-plan-btn"
              data-testid={`recipe-card-add-plan-${id}`}
              onClick={() => onAddToPlan(id)}
            >
              <Icon name="cal" size="sm" />
              <span>{addToPlanLabel}</span>
            </button>
          ) : null}
          {shareCaption ? (
            <p
              className={
                shareCaptionChanged
                  ? 'edo-share-cap edo-share-cap-changed'
                  : 'edo-share-cap'
              }
              data-testid={`share-recipe-caption-${id}`}
            >
              {shareCaption}
            </p>
          ) : null}
        </div>
      </article>
    );
  }

  return (
    <article
      className="edo-card edo-recipe edo-recipe-sm"
      data-testid={`recipe-card-${id}`}
    >
      <button
        type="button"
        className={
          hasPhoto
            ? 'edo-rimg edo-rimg-has-photo edo-recipe-thumb-btn'
            : `edo-rimg edo-rimg-ph edo-rimg-${tone} edo-recipe-thumb-btn`
        }
        aria-label={openLabel}
        onClick={() => onOpen(id)}
      >
        {hasPhoto ? (
          <img
            src={photo.src}
            alt={title}
            width={photo.width}
            height={photo.height}
            loading="lazy"
            decoding="async"
          />
        ) : (
          <span
            className="edo-rimg-placeholder"
            role="img"
            aria-label={imageLabel}
          >
            <Icon name="leaf" />
          </span>
        )}
      </button>

      <div className="edo-grow edo-recipe-sm-body">
        <div className="edo-row edo-row-between">
          <span className="edo-recipe-tg">
            {mealLabel} · {cuisineLabel}
          </span>
          <SaveButton
            saved={saved}
            onToggle={() => onToggleSave(id)}
            saveLabel={saveLabel}
            unsaveLabel={unsaveLabel}
          />
          {onShare && shareLabel ? (
            <button
              type="button"
              className="edo-share-iconbtn"
              aria-label={shareLabel}
              data-testid={`share-recipe-${id}`}
              onClick={() => onShare(id)}
            >
              <Icon name="link" size="sm" />
            </button>
          ) : null}
        </div>

        <button
          type="button"
          className="edo-recipe-title-btn"
          onClick={() => onOpen(id)}
        >
          <h3>{title}</h3>
        </button>

        <div className="edo-recipe-meta">
          <span>
            <Icon name="flame" size="sm" />
            {kcalLabel}
          </span>
          <span>
            <Icon name="clock" size="sm" />
            {minutesLabel}
          </span>
          <span>{proteinLabel}</span>
        </div>

        <div className="edo-row edo-row-between edo-ai-card-row">
          {antiInflammatory ? (
            <AntiInflammatoryBadge
              status={antiInflammatory.status}
              label={antiInflammatory.label}
              ariaLabel={antiInflammatory.ariaLabel}
              testId={`ai-badge-${id}`}
            />
          ) : null}
          <Stars
            rating={rating}
            onRate={(stars) => onRate(id, stars)}
            groupLabel={ratingGroupLabel}
            starLabel={starLabel}
          />
        </div>
        {addToPlanLabel && onAddToPlan ? (
          <button
            type="button"
            className="edo-btn edo-btn-secondary edo-recipe-plan-btn"
            data-testid={`recipe-card-add-plan-${id}`}
            onClick={() => onAddToPlan(id)}
          >
            <Icon name="cal" size="sm" />
            <span>{addToPlanLabel}</span>
          </button>
        ) : null}
        {shareCaption ? (
          <p
            className={
              shareCaptionChanged
                ? 'edo-share-cap edo-share-cap-changed'
                : 'edo-share-cap'
            }
            data-testid={`share-recipe-caption-${id}`}
          >
            {shareCaption}
          </p>
        ) : null}
      </div>
    </article>
  );
}

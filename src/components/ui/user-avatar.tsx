import { memo } from 'react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { initials } from '@/lib/format';

/**
 * Standard user avatar: image when present, generated initials fallback.
 * Wraps the Avatar/AvatarImage/AvatarFallback combo so feature code
 * stops re-implementing initials logic. The fallback uses the shared
 * `initials()` helper from format.ts — recruitment-detail-dialog and
 * design.tsx had drifted local copies that this consolidates.
 *
 * Memoised because the most common consumer is a list/table cell: the
 * surrounding row often re-renders for unrelated reasons (selection
 * state, hover, etc.) and the avatar can stay stable.
 */
export interface UserAvatarProps extends React.ComponentProps<typeof Avatar> {
  name: string | null | undefined;
  src?: string | null;
  /** Override the alt attribute on the image; defaults to `name`. */
  alt?: string;
}

function UserAvatarImpl({ name, src, alt, ...props }: UserAvatarProps) {
  return (
    <Avatar {...props}>
      {src ? <AvatarImage src={src} alt={alt ?? name ?? ''} /> : null}
      <AvatarFallback aria-label={name ?? undefined}>{initials(name)}</AvatarFallback>
    </Avatar>
  );
}

export const UserAvatar = memo(UserAvatarImpl);

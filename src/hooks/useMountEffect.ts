import { useEffect } from 'react';

import { useCommittedRef } from '@/hooks/useCommittedRef';

export function useMountEffect(effect: () => void | (() => void)): void {
  const effectRef = useCommittedRef(effect);
  useEffect(() => effectRef.current(), [effectRef]);
}

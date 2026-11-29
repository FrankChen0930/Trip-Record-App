'use client';

import { useEffect, useRef } from 'react';
import { useToast } from '@/components/Toast';
import { parseOAuthErrorUrl } from '../errors';

export function OAuthErrorToast() {
  const { toast } = useToast();
  const checked = useRef(false);

  useEffect(() => {
    if (checked.current) return;
    checked.current = true;
    const error = parseOAuthErrorUrl(window.location.href);
    if (!error) return;
    window.history.replaceState(window.history.state, '', error.cleanedUrl);
    toast(error.message, 'error');
  }, [toast]);

  return null;
}

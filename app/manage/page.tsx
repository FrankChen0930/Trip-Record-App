'use client';
import { Suspense } from 'react';
import Management from '@/features/management/Management';
import '@/features/management/style.css';
export default function Page() { return <Suspense><Management /></Suspense>; }

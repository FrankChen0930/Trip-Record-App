'use client';
import { useParams } from 'next/navigation';
import RecycleBin from '@/features/recycle/RecycleBin';
export default function Page() { const {id}=useParams<{id:string}>();return <RecycleBin tripId={id}/>; }

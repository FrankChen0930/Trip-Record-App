import { entry, privateDir } from './common.mjs';
entry(import.meta,async()=>privateDir(process.argv[2]));

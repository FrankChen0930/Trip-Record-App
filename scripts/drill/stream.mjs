import { Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
/** TOC readers may stop before EOF. Drain remaining plaintext in memory so GPG
 * can authenticate the entire archive. Consumer exit status is checked separately.
 * No bytes are persisted or printed. Ordinary restore uses a strict pipeline.
 */
export async function inspectAndDrain(readable, consumer) {
  consumer.on('error',()=>{});
  const sink=new Writable({
    write(chunk,_encoding,done) {
      if(consumer.destroyed || consumer.writableEnded) {done();return;}
      consumer.write(chunk,()=>done());
    },
    final(done) {consumer.end();done();},
  });
  await pipeline(readable,sink);
}

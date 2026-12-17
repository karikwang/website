const assert=require('node:assert/strict');
const ClipQR=require('../../lib/clip/qr.js');
function read(matrix){
 // Independent byte-mode decoder for v3-M without damaged modules.
 const n=matrix.length;assert.equal(n,29);
 const format=Array.from({length:15},(_,i)=>Number(matrix[i<6?i:i<8?i+1:n-15+i][8])<<i).reduce((a,b)=>a|b)^0x5412;
 const mask=(format>>10)&7;assert.equal(format>>13,0);
 const flip=(r,c)=>[(r+c)%2,r%2,c%3,(r+c)%3,((r>>1)+Math.floor(c/3))%2,r*c%2+r*c%3,(r*c%2+r*c%3)%2,(r*c%3+(r+c)%2)%2][mask]===0;
 const bits=[];let up=true;
 for(let x=n-1;x>0;x-=2,up=!up){
  if(x===6)x--;
  for(let i=0;i<n;i++){
   const y=up?n-1-i:i;
   for(let c=x;c>=x-1;c--){
    if(y===6 || c===6 || (c<9 && y<9) || (c<9 && y>=n-8) || (c>=n-8 && y<9) || (Math.abs(y-22)<3 && Math.abs(c-22)<3))continue;
    bits.push(+matrix[y][c] ^ +flip(y,c));
   }
  }
 }
 const take=len=>parseInt(bits.splice(0,len).join(''),2);
 assert.equal(take(4),4);
 const len=take(8);return Array.from({length:len},()=>String.fromCharCode(take(8))).join('');
}
for(const name of ['red-fox','rainy-tiger','sand-car','kiwi-egg','brave-koala','green-apple','red-sun-fox','brave-owl-honey']){
 let url='https://go.karik.wang/'+name;
 assert.equal(read(ClipQR(url)),url);console.log('decoded:',url)
}

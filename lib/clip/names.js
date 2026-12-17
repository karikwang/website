'use strict';
const {randomInt} = require('node:crypto');
const first = ('red blue lime pink mint gold plum rose gray jade ink snow aqua sky navy sand fern rust kiwi teal ' +
  'big tiny mini tall deep high low flat thin wide slim fast slow hot warm cold cool dry wet new old ' +
  'soft loud calm shy kind wild free good nice fine glad pure safe easy even happy magic lucky neat busy ' +
  'rich wise fair late lazy swift light brave smart sweet bold quiet still hazy sunny clear foggy misty dark ' +
  'pale clean fresh round small crisp mild open young merry quick cozy snowy windy rainy vivid grand').split(' ');
const last = ('cat dog fox bear wolf fish frog bird bee ant owl duck swan crab seal bat hen rat pig goat cow ape ' +
  'yak deer mole hare kite dove crow panda otter tiger lion koala mouse whale zebra snail eagle horse sheep ' +
  'pine oak leaf tree seed fern pear peach apple lemon grape lime plum berry nut bean corn pea rice cake pie ' +
  'milk tea cup soup egg toast jam bread honey ice salt mint candy bun taco chip pizza ' +
  'sun moon star sky sea bay lake pond wave rain wind snow fire hill rock sand path field cloud river coast ' +
  'ship boat sail car bus van bike road park home room door lamp desk pen key bell box bag book note page ' +
  'hat cap sock shoe coat ring ball drum horn song map coin gem flag arch tent barn nest town train').split(' ');
const pick = list => list[randomInt(list.length)];
const middle = ('ash air arm art bag bar bay bed bee bin bit bow box boy bug bus cab can cap car cat cow cup cut day den dew dog dot dry ear egg elf elm end fan fat fig fin fir fit fly fog fox fun fur gem gum hat hay hen hip hot ice ink jar jet job joy key kid kit lap leg lid lip log low map mat may mix mug net new nut oak oil old one owl pad pan pea pen pet pie pig pin pot red rib row rug run sea set shy sky sun tea top toy tub two van web wet win yak yes zoo').split(' ');
const valid = value => typeof value === 'string' && /^[a-z]{2,5}-[a-z]{3}-[a-z]{2,5}$/.test(value);
function shortName() {
  return [pick(first),pick(middle),pick(last)].join('-');
}
module.exports = {shortName, valid};
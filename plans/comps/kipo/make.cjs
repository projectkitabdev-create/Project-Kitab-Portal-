// Draws Kipo from the owner's pen sketch. Coordinates are the sketch's own pixels, so he can be laid over it.
// node make.cjs <web folder> [sketch.jpg] [preview folder]
const fs = require('fs'), path = require('path');
const C = { ink: '#0b2234', skin: '#8ecbd8', skinD: '#67afc1', skinL: '#b4e0e8', ear: '#f7b79c', earD: '#e79a7d', gold: '#f5b800', goldD: '#d69a00', goldL: '#ffd865',
  shirt: '#fffaf0', shirtD: '#dfe6e2', teal: '#0a6b80', tealD: '#075063', shoe: '#e2703f', shoeD: '#bd5429', blush: '#f3a994', nail: '#fff4e2' };
let ids = 0;
const W = 15;
// One part: flat colour, one crescent of shade on the lower right, and an ink line a little heavier on that side.
function part(d, fill, shade, { dx = -20, dy = -18, extra = '', line = true } = {}) {
  const id = 'k' + ++ids;
  return `<clipPath id="${id}"><path d="${d}"/></clipPath>` +
    (line ? `<path d="${d}" transform="translate(3 5)" class="i"/>` : '') +
    `<g clip-path="url(#${id})"><path d="${d}" fill="${shade}"/><path d="${d}" fill="${fill}" transform="translate(${dx} ${dy})"/>${extra}</g>` +
    (line ? `<path d="${d}" class="i"/>` : '');
}
const ln = (d, w = W, c = C.ink) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;

const earL = 'M700 560C600 500 420 402 280 416C180 428 142 500 172 556C194 598 240 612 270 638C232 664 234 712 274 746C340 802 470 818 700 812Z';
const earLin = 'M700 640C560 520 420 476 300 488C240 496 224 528 246 556C272 588 322 604 334 640C308 670 318 702 356 722C430 758 540 762 700 756Z';
const earR = 'M1200 570C1340 470 1540 366 1704 368C1796 372 1834 440 1812 494C1794 536 1738 552 1712 582C1748 616 1746 668 1696 704C1612 762 1470 790 1200 790Z';
const earRin = 'M1200 690C1380 520 1550 446 1690 440C1742 442 1758 474 1738 500C1708 532 1656 546 1648 586C1668 620 1656 654 1606 678C1520 716 1400 732 1200 736Z';
const head = 'M580 700C574 500 730 356 965 356C1196 356 1338 500 1338 694C1338 862 1196 968 958 970C722 972 586 872 580 700Z';
const crown = 'M640 470C600 330 730 202 945 200C1090 200 1168 262 1196 392C1130 342 1064 322 980 322C850 322 740 372 640 470Z';
const brim = 'M612 494C598 448 616 408 656 376C740 312 880 280 1000 280C1110 282 1206 330 1238 398C1250 428 1232 452 1204 440C1138 392 1070 366 980 364C850 364 740 412 660 494C644 510 620 512 612 494Z';
const trunk = 'M1206 926C1178 856 1198 758 1144 690C1108 652 1052 636 996 638C880 642 790 710 788 806C788 898 850 962 922 1004C986 1040 1060 1064 1140 1060C1230 1056 1312 1040 1318 1012C1320 994 1300 990 1312 972C1326 950 1306 936 1278 938C1250 940 1224 938 1206 926Z';
const shirt = 'M740 930C660 975 596 1046 548 1112C574 1156 616 1200 660 1230C692 1206 722 1178 752 1150C752 1196 748 1236 742 1284C920 1304 1120 1298 1284 1256C1282 1200 1274 1146 1264 1092C1284 1104 1304 1114 1324 1122C1362 1098 1400 1072 1434 1042C1386 974 1324 920 1250 890Z';
const armL = 'M600 1080C552 1130 500 1180 482 1220C474 1262 498 1296 534 1294C586 1286 632 1236 668 1190Z';
const armR = 'M1390 1000C1444 1050 1494 1112 1512 1150C1518 1186 1478 1204 1440 1196C1398 1180 1356 1130 1318 1086Z';
const pants = 'M728 1262C726 1290 728 1310 728 1336C690 1400 684 1490 712 1560L1000 1566C1008 1516 1016 1470 1026 1424C1040 1470 1054 1520 1066 1572L1334 1548C1356 1460 1342 1370 1304 1300C1304 1276 1302 1256 1296 1236Z';
const shoeL = 'M690 1584C688 1540 752 1510 838 1512C920 1514 986 1544 1000 1584C1000 1596 992 1600 980 1600L708 1600C696 1600 690 1596 690 1584Z';
const shoeR = 'M1052 1584C1064 1536 1140 1498 1236 1498C1310 1500 1358 1536 1360 1580C1360 1594 1352 1600 1340 1600L1070 1600C1058 1600 1052 1596 1052 1584Z';

const nail = (x, y, r) => `<ellipse cx="${x}" cy="${y}" rx="17" ry="12" transform="rotate(${r} ${x} ${y})" fill="${C.nail}"/>`;
const ears = part(earL, C.skin, C.skinD, { extra: `<path d="${earLin}" fill="${C.ear}"/><clipPath id="ke1"><path d="${earLin}"/></clipPath><path d="M600 440C530 560 520 700 570 830H760V440Z" fill="${C.earD}" clip-path="url(#ke1)"/>` }) +
  part(earR, C.skin, C.skinD, { extra: `<path d="${earRin}" fill="${C.ear}"/><clipPath id="ke2"><path d="${earRin}"/></clipPath><path d="M1330 420C1396 540 1404 690 1352 810H1180V420Z" fill="${C.earD}" clip-path="url(#ke2)"/>` });
const body = part(armL, C.skin, C.skinD, { extra: nail(504, 1254, 62) + nail(536, 1276, 8) }) + part(armR, C.skin, C.skinD, { extra: nail(1490, 1158, -62) + nail(1456, 1178, 14) }) +
  part(pants, C.teal, C.tealD, { extra: ln('M716 1338C900 1348 1130 1342 1320 1304', 11) + ln('M1026 1424C1022 1400 1020 1384 1020 1366', 9) }) +
  part(shoeL, C.shoe, C.shoeD, { extra: `<path d="M680 1576H1010V1610H680Z" fill="${C.nail}"/>` + ln('M680 1574H1010', 9) }) +
  part(shoeR, C.shoe, C.shoeD, { extra: `<path d="M1040 1576H1370V1610H1040Z" fill="${C.nail}"/>` + ln('M1040 1574H1370', 9) }) +
  part(shirt, C.shirt, C.shirtD, { extra: `<path d="M860 960C930 1050 1060 1110 1180 1104C1270 1098 1336 1068 1348 1016C1352 986 1330 950 1290 930L1200 900L860 900Z" fill="${C.shirtD}"/>` + ln('M560 1090C590 1134 630 1172 676 1204', 20, C.gold) + ln('M1284 1106C1340 1078 1386 1048 1430 1008', 20, C.gold) }) +
  // an open book on the shirt
  `<path d="M1010 1168C980 1146 944 1142 910 1150V1226C944 1218 980 1224 1010 1244C1040 1222 1076 1214 1110 1218V1142C1076 1138 1040 1146 1010 1168Z" fill="${C.gold}"/>` + ln('M1010 1168C980 1146 944 1142 910 1150V1226C944 1218 980 1224 1010 1244C1040 1222 1076 1214 1110 1218V1142C1076 1138 1040 1146 1010 1168V1240', 10);
const face = `<ellipse cx="690" cy="752" rx="62" ry="38" fill="${C.blush}"/><ellipse cx="1262" cy="726" rx="50" ry="36" fill="${C.blush}"/>`;
const eyes = ln('M684 600C722 606 754 618 782 638C754 646 726 658 700 676', 23) + ln('M1200 570C1168 576 1140 588 1114 608C1142 616 1168 628 1192 646', 23) + ln('M684 548C702 526 730 520 754 532', 16) + ln('M1122 506C1142 488 1170 486 1190 500', 16);
const headG = part(head, C.skin, C.skinD, { extra: face, dx: -24, dy: -22 }) +
  part('M724 236C722 186 768 158 812 172C848 184 858 222 842 248C810 280 744 280 724 236Z', C.goldL, C.gold, { dx: -12, dy: -12 }) +
  part(crown, C.gold, C.goldD, { dx: -26, dy: -10, extra: ln('M800 224C760 270 740 310 736 360', 9, C.goldD) + ln('M950 200C946 230 944 260 946 300', 9, C.goldD) + ln('M1070 222C1096 256 1110 290 1112 330', 9, C.goldD) }) +
  part(brim, C.goldL, C.gold, { dx: -8, dy: -20, extra: [[664, 384, 690, 456], [742, 334, 766, 408], [836, 302, 850, 376], [934, 284, 938, 362], [1032, 284, 1026, 366], [1126, 312, 1106, 384], [1202, 362, 1172, 418]].map(([a, b, c, d]) => ln(`M${a} ${b}L${c} ${d}`, 9, C.goldD)).join('') }) + eyes +
  part(trunk, C.skin, C.skinD, { dx: -24, dy: -24, extra: `<path d="M840 760C860 706 930 672 1000 674" fill="none" stroke="${C.skinL}" stroke-width="26" stroke-linecap="round"/><path d="M1290 930C1262 956 1262 1012 1292 1050L1350 1050V930Z" fill="${C.ear}"/>` }) +
  [ 'M842 846C856 806 890 772 934 754', 'M876 912C916 858 1010 818 1108 826', 'M1012 734C1062 726 1110 740 1144 766', 'M1040 912C1074 902 1110 902 1140 908', 'M1284 946C1266 970 1266 1006 1286 1030'].map((d) => ln(d, 9)).join('');
const wrap = (vb, inner) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" role="img" aria-label="Kipo the elephant"><style>.i{fill:none;stroke:${C.ink};stroke-width:${W}px;stroke-linejoin:round;stroke-linecap:round}</style>${inner}</svg>\n`;
fs.writeFileSync(path.join(__dirname, 'kipo.svg'), wrap('120 120 1740 1520', ears + body + headG));

fs.writeFileSync(path.join(__dirname, 'kipo-head.svg'), wrap('415 118 1080 1080', '<path d="M400 100H1500V1200H400Z" fill="#dcedf2"/>' + ears.replace(/#k|"k/g, (m) => m + 'h') + part('M740 930C660 975 596 1046 548 1112L500 1300H1500L1434 1042C1386 974 1324 920 1250 890Z', C.shirt, C.shirtD).replace(/#k|"k/g, (m) => m + 'h') + headG.replace(/#k|"k/g, (m) => m + 'h')));

if (process.argv[2]) (async () => {
  const { chromium } = require('module').createRequire(path.resolve(process.argv[2], 'package.json'))('playwright');
  const b64 = (f, t) => `data:${t};base64,` + fs.readFileSync(f).toString('base64'); const O = process.argv[4] || __dirname;
  const k = b64(path.join(__dirname, 'kipo.svg'), 'image/svg+xml'), h = b64(path.join(__dirname, 'kipo-head.svg'), 'image/svg+xml'), s = b64(process.argv[3], 'image/jpeg');
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1500, height: 1130 } });
  await p.setContent(`<body style="margin:0;display:grid;grid-template-columns:900px 600px;grid-template-rows:790px 340px;background:#eef5f4">
   <img src="${k}" style="width:900px"><div style="position:relative;overflow:hidden;background:#fff"><img src="${s}" style="width:676px;position:absolute;left:-42px;top:60px"><img src="${k}" style="position:absolute;opacity:.45;left:${-42 + 120 * 676 / 1964}px;top:${60 + 120 * 676 / 1964}px;width:${1740 * 676 / 1964}px"></div>
   <div style="display:flex;gap:26px;align-items:center;padding:20px">${[180, 96, 56, 40, 28].map((n) => `<span style="width:${n}px;height:${n}px;border-radius:50%;overflow:hidden"><img src="${h}" style="width:100%;display:block"></span>`).join('')}</div>
   <div style="background:#0b2234;display:grid;place-items:center"><img src="${k}" style="height:310px"></div>`);
  await p.waitForTimeout(400); await p.screenshot({ path: path.join(O, 'kipo-check.png') }); await b.close();
})();

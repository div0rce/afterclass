// @quad/config — what stands round each hall at Rutgers–New Brunswick (tenant #1 data only). Halls stand
// with the halls of their own group: Bishop Beach, Bishop Quad, the river dorms, Barr/Allen/Mattia/
// Metzger, the suites, the Quads, Lynton Towers and the Cook and Douglass pairs, as the university
// groups them (https://ruoncampus.rutgers.edu/living-on-campus). Which one is next to which, and the
// dining halls, lecture halls and shops over the road, are a sketch of the place and not a map of it.
import type { hall } from '@quad/core';
import { BARN, CENTER, CHAPEL, DECK, DINING, GLASSHOUSE, GYM, LABS, LECTURES, LIBRARY, OFFICES, OLD_HALL, SHOPS, blockRound, bodyOf, houseBody, type Body, type Plan } from './block.js';

const HOUSE = { near: [houseBody('yellow'), houseBody('brick')], across: [houseBody('white'), houseBody('grey'), houseBody('green'), houseBody('blue')], gap: 60 };

export function onTheirBlocks(all: readonly hall.Hall[]): hall.Hall[] {
  const h = (...ids: readonly string[]): Body[] => ids.map((id) => bodyOf(all.find((x) => x.id === id)!.look));
  const plans: Readonly<Record<string, Plan>> = {
    brett: { near: h('tinsley'), across: h('demarest', 'mettler') },
    demarest: { near: h('mettler'), across: h('brett', 'tinsley') },
    mettler: { near: h('demarest'), across: h('tinsley', 'stonier') },
    stonier: { near: h('brett'), across: h('demarest', 'hardenbergh') },
    tinsley: { near: h('mettler'), across: h('demarest', 'brett'), road: 400 },

    campbell: { near: h('hardenbergh'), across: [...h('stonier'), CENTER] },
    frelinghuysen: { near: h('hardenbergh'), across: [...h('clothier'), LECTURES] },
    hardenbergh: { near: h('frelinghuysen'), across: [...h('clothier'), ...h('stonier')] },

    clothier: { near: h('leupp'), across: [...h('frelinghuysen'), DINING] },
    hegeman: { near: h('pell'), across: [...h('wessels'), DINING] },
    leupp: { near: h('hegeman'), across: [...h('wessels'), DINING] },
    pell: { near: h('leupp'), across: [...h('hegeman'), DINING] },
    wessels: { near: h('leupp'), across: [...h('pell'), DINING] },

    'honors-college': { near: [LECTURES], across: [OLD_HALL, LIBRARY, CENTER] },
    'sojourner-truth': { near: [SHOPS], across: [CENTER, DINING] },
    'university-center': { near: [SHOPS], across: [SHOPS, OFFICES] },

    allen: { near: h('barr'), across: [...h('mattia'), DINING] },
    barr: { near: h('allen'), across: [...h('metzger'), CENTER] },
    mattia: { near: h('metzger'), across: [...h('allen'), DINING] },
    metzger: { near: h('mattia'), across: [...h('barr'), CENTER] },
    best: { near: h('thomas'), across: [LABS, CENTER] },
    crosby: { near: h('judson'), across: [...h('winkler'), LABS] },
    judson: { near: h('crosby'), across: [...h('morrow'), LABS] },
    mccormick: { near: h('thomas'), across: [...h('best'), CENTER] },
    morrow: { near: h('judson'), across: [...h('thomas'), LABS] },
    thomas: { near: h('morrow'), across: [...h('best'), LABS] },
    winkler: { near: h('crosby'), across: [...h('morrow'), GYM] },
    buell: { near: h('johnson'), across: [LABS, ...h('johnson')] },
    johnson: { near: h('buell'), across: [LABS, ...h('buell')] },
    marvin: { near: h('nichols'), across: [...h('richardson'), GYM] },
    nichols: { near: h('marvin'), across: [...h('silvers'), GYM] },
    richardson: { near: h('silvers'), across: [...h('marvin'), LABS] },
    silvers: { near: h('richardson'), across: [...h('nichols'), LABS] },

    'livingston-apartments': { near: [SHOPS], across: [DINING, CENTER] },
    'lynton-north': { near: h('lynton-south'), across: [LECTURES, DINING] },
    'lynton-south': { near: h('lynton-north'), across: [LECTURES, GYM] },
    'quad-1': { near: h('quad-2'), across: [...h('quad-3'), CENTER] },
    'quad-2': { near: h('quad-3'), across: [...h('quad-1'), CENTER] },
    'quad-3': { near: h('quad-2'), across: [...h('quad-1'), GYM] },

    helyar: { near: [GLASSHOUSE], across: [BARN, LABS] },
    henderson: { near: h('new-gibbons'), across: [OLD_HALL, GYM] },
    jameson: { near: [OLD_HALL], across: [CHAPEL, LIBRARY] },
    katzenbach: { near: h('woodbury'), across: [DINING, LIBRARY] },
    lippincott: { near: h('nicholas'), across: [DINING, OLD_HALL] },
    'new-gibbons': { near: h('henderson'), across: [OLD_HALL, CHAPEL] },
    newell: { near: h('starkey'), across: [GLASSHOUSE, LABS] },
    nicholas: { near: h('lippincott'), across: [DINING, LECTURES] },
    perry: { near: h('voorhees'), across: [LABS, GLASSHOUSE] },
    starkey: { near: h('newell'), across: [GLASSHOUSE, BARN] },
    voorhees: { near: h('perry'), across: [LABS, BARN] },
    woodbury: { near: h('katzenbach'), across: [DINING, CHAPEL] },

    aspire: { near: [SHOPS], across: [OFFICES, SHOPS] },
    premiere: { near: [DECK], across: [SHOPS, OFFICES] },
    rockoff: { near: [SHOPS], across: [SHOPS, CHAPEL] },
    standard: { near: [OFFICES], across: [SHOPS, DECK] },
    verve: { near: [SHOPS], across: [DECK, OFFICES] },
    vue: { near: [SHOPS], across: [OFFICES, DECK] },

    house: { near: [houseBody('yellow'), houseBody('blue')], across: [houseBody('brick'), houseBody('grey'), houseBody('green')], gap: 60 },
    'house-brick': { near: [houseBody('white'), houseBody('yellow')], across: [houseBody('blue'), houseBody('green'), houseBody('grey')], gap: 60 },
    'house-yellow': { near: [houseBody('brick'), houseBody('grey')], across: [houseBody('white'), houseBody('blue'), houseBody('green')], gap: 60 },
    'house-tall': { near: [houseBody('green'), houseBody('white')], across: [houseBody('yellow'), houseBody('brick'), houseBody('grey')], gap: 60 },
    'somewhere-else': HOUSE,
  };
  return all.map((x) => (plans[x.id] ? blockRound(x, plans[x.id]!) : x));
}

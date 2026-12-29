// ============================================================
// ORIGINAL SOFTWARE
//
// Creator: Randy Vickers
// Software Architect: Randy Vickers
// Copyright (c) 2026 Randy Vickers
//
// License: MIT
// File Lens is distributed under the MIT License, permitting use,
// modification, redistribution, and commercial application, subject to
// preservation of the original copyright and license notices; attribution
// to File Lens by Randy Vickers is encouraged.
// See the LICENSE file.
// ============================================================
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { withoutPictures, type WebsiteCapture } from '../core/website';
import type { LayoutSpec } from '../core/layoutSpec';
import { isPicture, measured, pictureTiles, project, viewsOf } from './webLab';

const url = 'https://example.test/home';
const shot = {view:'desktop' as const, width:1366, height:900, file:'desktop.png', sha256:'5'.repeat(64), dataUrl:'data:image/png;base64,AA=='};
const capture: WebsiteCapture = {
  startUrl:url, startedAt:'', finishedAt:'', options:{ maxPages:1,maxDepth:0 },
  pages:[{url,requestedUrl:url, depth:0,title:'Home', description:'', headings:[],navLinks:[],links:[],forms:[],buttons:[],
    images:0,imagesWithoutAlt:0,text:'',colours:{},fonts:{},inlineScripts:0,inlineScriptBytes:0,headers:{},screenshots:[shot]}],
  requests:[{url:url+'/app.js?private=true',pageUrl:url,type:'Script',method:'GET'},
    {url:url+'/other.css',pageUrl:url+'/other',type:'Stylesheet',method:'GET'}],
  cookies:[],scripts:[],folder:'',notVisited:[]
};
const page = capture.pages[0];
describe('website projection', () => {
  it('scopes paths to this page and omits missing features', () => {
    const data = project(capture,page,'Layers');
    if (data?.kind !== 'parts') throw Error('Expected layers');
    expect(data.parts.map(p=>p.id)).toEqual(['desktop','Script','Network']);
    expect(data.display?.resources[0].paths).toEqual(['example.test/home/app.js']);
    expect(data.display?.notes.desktop).toContain('not measured');
  });
  it('only projects captured device views', () => {
    const data = project(capture,page,'Devices');
    expect(data?.kind === 'parts' && data.parts.map(p=>p.id)).toEqual(['desktop']);
    expect(project(capture,{...page,screenshots:[]},'Devices')).toBeNull();
    const tablet = {width:820, height:1180, file:'tablet.png', dataUrl:shot.dataUrl}, phone = {...shot, view:'phone' as const, width:390, height:844};
    const all = project(capture,{...page,screenshots:[phone,shot],tablet},'Devices');
    expect(all?.kind === 'parts' && all.parts.map(p=>p.name)).toEqual(['Desktop · 1366 px','Tablet · 820 px','Phone · 390 px']);
    expect(viewsOf({...page,tablet:{...tablet,dataUrl:undefined}}).map(v=>v.view)).toEqual(['desktop']); // a saved capture without its pictures
    expect(JSON.stringify(withoutPictures([{...page,tablet}]))).not.toContain('base64');
  });
  it('says why there is no tablet picture, and calls the requests what they are: recorded', () => {
    const lacks = (more: object) => { const d = project(capture,{...page,...more},'Devices'); return d?.kind === 'parts' ? d.display?.lacks : undefined; };
    expect(lacks({tabletError:'Browser command Page.captureScreenshot timed out after 30 s.'})).toBe('No tablet picture: Browser command Page.captureScreenshot timed out after 30 s.'); expect(lacks({})).toBeUndefined();
    const data = project(capture,page,'Layers'); expect(data?.kind === 'parts' && data.parts.at(-1)?.name).toBe('Recorded requests · 1');
  });
  it('shows with a page only what the page itself asked for, not what a frame of another site did', () => {
    const theirs = {url:'https://ads.test/ad.js',pageUrl:url,type:'Script',method:'GET',otherFrame:true}, d = project({...capture,requests:[...capture.requests,theirs]},page,'Layers');
    expect(d?.kind === 'parts' && d.parts.map(p=>p.name)).toEqual(['Desktop · 1366 px','JavaScript · 1','Recorded requests · 1']);
  });
  it('cuts out the biggest pictures of the first screen, from left to right', () => {
    const box = (kind: string, x: number, y: number, w: number, h: number) => ({kind,x,y,w,h});
    const spec = {url, viewport:{width:1366,height:900}, elements:[box('media',900,100,300,200),box('text',0,0,1366,900),box('media',50,100,200,150),box('media',400,850,400,400),box('media',10,10,15,15),box('media',500,100,120,90),box('media',0,2000,500,500)]} as unknown as LayoutSpec;
    expect(pictureTiles(spec,1366,900)).toEqual([{x1:50,x2:250,y1:100,y2:250},{x1:400,x2:800,y1:850,y2:900},{x1:900,x2:1200,y1:100,y2:300}]);
    const data = project(capture,page,'Layers',spec);
    expect(data?.kind === 'parts' && data.parts.map(p=>p.id)).toEqual(['desktop','media','layout','Script','Network']);
    expect(data?.kind === 'parts' && data.display?.notes.layout).toContain('7 elements');
  });
  it('knows the picture that was measured by its bytes, not by what the capture says about it', async () => {
    const png = Uint8Array.from({length:70000}, (_,i) => i%251), sha = createHash('sha256').update(png).digest('hex'), as = (b: Uint8Array) => `data:image/png;base64,${Buffer.from(b).toString('base64')}`;
    expect(await isPicture(as(png),sha)).toBe(true); const other = png.slice(); other[69999]++; expect(await isPicture(as(other),sha)).toBe(false);
    expect(await isPicture(undefined,sha)).toBe(false); expect(await isPicture(as(png),undefined)).toBe(false);
  });
  it('rejects mismatched or malformed layout measurements', () => {
    const spec = {url,viewport:{width:1366,height:900},elements:[{x:5,y:6,w:300,h:80}],screenshot:shot.sha256};
    expect(measured(spec,page,shot)).toBe(spec);
    // Same page, same width, but measured on another picture, or on one nobody knows.
    expect(measured({...spec,screenshot:'6'.repeat(64)},page,shot)).toBeUndefined(); expect(measured({...spec,screenshot:undefined},page,{...shot,sha256:undefined})).toBeUndefined();
    expect(measured({...spec,url:url+'/other'},page,shot)).toBeUndefined();
    expect(measured(spec,page,{...shot,width:390})).toBeUndefined();
    expect(measured({...spec,elements:[{}]},page,shot)).toBeUndefined();
  });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {tvPixelRatio,nextTvLevel} from '../assets/display/games/bowling/tv-quality.mjs';

test('TV raster budget caps both dimensions without upscaling small displays',()=>{
 for(const [w,h,dpr,level,expected] of [
  [1920,1080,1,0,2/3],[3840,2160,1,0,1/3],[1280,720,2,0,1],
  [640,360,1,0,1],[1920,1080,1,3,4/9],[2560,1080,1,0,.5]
 ])assert.ok(Math.abs(tvPixelRatio(w,h,dpr,level)-expected)<1e-9);
});
test('isolated slow windows do not trigger a quality change',()=>{
 const a=nextTvLevel(0,0,45,75);
 assert.deepEqual(a,{level:0,slowWindows:1});
 assert.deepEqual(nextTvLevel(a.level,a.slowWindows,25,48),{level:0,slowWindows:0});
});
test('sustained slow frames downshift one level at a time',()=>{
 assert.deepEqual(nextTvLevel(0,1,45,75),{level:1,slowWindows:0});
 assert.deepEqual(nextTvLevel(1,1,45,75),{level:2,slowWindows:0});
 assert.equal(nextTvLevel(3,1,100,150).level,3);
});

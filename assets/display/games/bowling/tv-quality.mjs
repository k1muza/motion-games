// Remote TV raster budget. CSS dimensions, HUD and gameplay stay independent of canvas resolution.
export function tvPixelRatio(width,height,dpr,level=0){
 const heights=[720,600,540,480],h=heights[Math.max(0,Math.min(heights.length-1,level))];
 return Math.min(dpr,1.5,h/Math.max(1,height),(h*16/9)/Math.max(1,width));
}

export function nextTvLevel(level,slowWindows,meanMs,p95Ms){
 const slow=meanMs>38&&p95Ms>50;
 const windows=slow?slowWindows+1:0;
 return windows>=2&&level<3?{level:level+1,slowWindows:0}:{level,slowWindows:windows};
}

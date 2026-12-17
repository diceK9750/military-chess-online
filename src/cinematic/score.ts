/** Music direction uses only the route and public phase of the match. */
export function scoreTrack(screen:string,phase:number,finished:boolean){
 if(screen==='cpu-game'||screen==='local')return finished?'aftermath':phase===2?'decisive':phase===1?'tension':'march';
 if(screen==='cpu-setup'||screen==='cpu-select'||screen==='operations')return 'deployment';
 return 'overture';
}
export function scoreUrl(track:string,screen:string,phase:number,finished:boolean){
 const base=import.meta.env.BASE_URL;
 if(track==='standard')return base+'audio/shenyang.mp3';
 if(track==='adaptive')return base+'cinematic/v51-'+scoreTrack(screen,phase,finished)+'.mp3';
 if(track.startsWith('v51-'))return base+'cinematic/'+track+'.mp3';
 return base+'cinematic/'+(track==='march-score'?'march':track)+'.mp3';
}

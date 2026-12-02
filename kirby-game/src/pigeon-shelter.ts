/** A dash can finish in Fly over the meadow. Only the supporting surface or a shelter ends the chase. */
const safeStates=new Set(['Swim','Boat','Cart','Balloon','Sleep','Wake','Sitting','Climb','Lookout','Swing','LeafDive','FireflyRide','Trampoline']);
export function pigeonShelter(state:string,ground:number,onRide=false,inArena=false){
 return onRide||inArena||ground>2||safeStates.has(state);
}

import assert from 'node:assert/strict';
import {test} from 'node:test';
import {pigeonShelter} from '../src/pigeon-shelter';

test('bread escapes on water, in the treehouse, during sleep and on meadow rides',()=>{
 for(const state of ['Swim','Climb','Lookout','LeafDive','Swing','Sleep','Wake','Cart','Balloon','Boat','FireflyRide','Trampoline','Sitting'])assert.ok(pigeonShelter(state,0),state);
 for(const state of ['Idle','Run','Push','Dash','Roll','Jump','Fly','Joy'])assert.equal(pigeonShelter(state,0),false,state);
 assert.ok(pigeonShelter('Walk',0,true),'boarding or walking along the balcony');
 assert.ok(pigeonShelter('Run',9),'an elevated platform');
 assert.ok(pigeonShelter('Idle',0,false,true),'arena');
});

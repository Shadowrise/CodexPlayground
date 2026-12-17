import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RepeatWrapping} from 'three';
import {createGroundTexture,createGrassDetail} from '../src/ground-texture';
import {MeadowLayout} from '../src/meadow-layout';

test('painted meadow keeps the signed trail distance and the warm and cool patches at their world positions',()=>{
 const layout=new MeadowLayout([]);
 layout.paths.length=layout.patches.length=0;layout.patches.push({x:0,z:0,rx:3,rz:3});
 // A metre per pixel with the origin exactly at the middle texel.
 const map=createGroundTexture(16.5,33,layout),pixels=map.image.data;
 const rgba=(x:number,z:number)=>{const i=((16-z)*33+16+x)*4;return Array.from(pixels.slice(i,i+4));};
 assert.deepEqual(rgba(0,0),[166,115,67,32]);
 assert.deepEqual(rgba(3,0),[148,114,55,128]);
 assert.deepEqual(rgba(10,-4),[115,150,54,255]);
 assert.deepEqual(rgba(10,-10),[59,116,78,255]);
 map.dispose();
});

test('painted blade strokes and pebbles share one cached opaque tile, separate from the menu background',()=>{
 const tile=createGrassDetail('meadow'),pixels=tile.image.data;
 assert.equal(createGrassDetail('meadow'),tile);assert.notEqual(createGrassDetail(),tile);
 assert.equal(tile.wrapS,RepeatWrapping);assert.equal(tile.wrapT,RepeatWrapping);assert(tile.generateMipmaps);
 assert.equal(pixels.length,512*512*4);
 assert(pixels.every((value,i)=>i%4!==3||value===255));
 assert(pixels[(12*512+260)*4]>220,'light blade');
 assert(pixels[197*4]<75,'dark blade crossing a tile edge');
 const stone=(7*512+398)*4;
 assert.equal(pixels[stone+1],177);assert.equal(pixels[stone+2],211);
});

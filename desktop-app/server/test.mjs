import {Codes} from './pairing.ts'
import assert from 'node:assert/strict'
const codes=new Codes()
const a=codes.issue('a',0),b=codes.issue('b',0)
assert.equal(codes.consume(a,60000),null)
assert.equal(codes.consume(b,59999),'b')
assert.equal(codes.consume(b,59999),null)
const c=codes.issue('a',0),d=codes.issue('a',1)
assert.equal(codes.consume(c,2),null)
assert.equal(codes.consume(d,2),'a')
console.log('PASS expiry, replay, replacement and isolation')

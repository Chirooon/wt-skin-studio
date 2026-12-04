import { test } from 'node:test';
import assert from 'node:assert/strict';
import { artUrl, classUrl, filterVehicles, flagUrl, recordVehicle, vehicleHistory } from '../src/vehicle-picker.ts';
const v=(slug,name,country,vehicle_type,vehicle_class)=>({slug,name,country,vehicle_type,vehicle_class,skin_count:5});
const de=v('germ_destroyer_class1924_leopard1932','Leopard','germany','ship','destroyer');
const fr=v('fr_destroyer_jaguar_class_leopard','Leopard','france','ship','destroyer');
const gb=v('uk_frigate_leopard','HMS Leopard','britain','ship','frigate');
const b29=v('b-29','B-29A-BN','usa','aircraft','bomber');
const list=[de,fr,gb,b29];
test('matches punctuation-insensitive names and internal IDs',()=>{
 assert.deepEqual(filterVehicles(list,'b29'),[b29]);
 assert.deepEqual(filterVehicles(list,'B 29A BN'),[b29]);
 assert.deepEqual(filterVehicles(list,'uk_frigate_leopard'),[gb]);
});
test('keeps duplicate names separate and filters by nation and branch',()=>{
 assert.equal(filterVehicles(list,'Leopard','ship').length,3);
 assert.deepEqual(filterVehicles(list,'Leopard','ship','france'),[fr]);
 assert.deepEqual(filterVehicles(list,'Great Britain Leopard'),[gb]);
 assert.deepEqual(filterVehicles(list,'Leopard','aircraft'),[]);
});
test('records unique recent vehicles and validates stored records',()=>{
 assert.deepEqual(recordVehicle([de,fr,gb],fr,2),[fr,de]);
 assert.deepEqual(vehicleHistory([de,de,null,{...fr,slug:'../x'},b29],8),[de,b29]);
});
test('uses official previews, flags and branch or class icons',()=>{
 assert.match(artUrl(b29.slug),/slots\/b-29\.png$/);
 assert.match(flagUrl(gb.country),/country_britain\.svg$/);
 assert.match(classUrl('ship','frigate'),/icon_frigate\.svg$/);
 assert.match(classUrl('helicopter'),/icon_attack_copter\.svg$/);
 assert.equal(flagUrl('constructor'),'');
});

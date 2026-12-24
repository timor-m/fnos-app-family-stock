import {afterEach,expect,it,vi} from 'vitest';
import {effectScope,ref,type EffectScope} from 'vue';
import {useSortPreference} from '../../packages/ui/src/composables/useSortPreference';
const scopes:EffectScope[]=[];
afterEach(()=>{scopes.splice(0).forEach(scope=>scope.stop());vi.restoreAllMocks();localStorage.clear();});
function preferences(owner=ref('alice')){
 const scope=effectScope();scopes.push(scope);
 return {owner,scope,...scope.run(()=>({inventory:useSortPreference('inventory',owner),expiry:useSortPreference('expiry',owner),wardrobe:useSortPreference('wardrobe',owner)}))!};
}
it('restores independent inventory, expiry and wardrobe selections after remount',()=>{
 const first=preferences();first.inventory.value='created-desc';first.expiry.value='name-desc';first.wardrobe.value='price-asc';first.scope.stop();
 const reentered=preferences();expect(reentered.inventory.value).toBe('created-desc');expect(reentered.expiry.value).toBe('name-desc');expect(reentered.wardrobe.value).toBe('price-asc');
});
it('isolates accounts and restores each account when switching back',()=>{
 const state=preferences();state.inventory.value='date-desc';state.wardrobe.value='name-asc';state.owner.value='bob';expect(state.inventory.value).toBe('name-asc');expect(state.wardrobe.value).toBe('created-desc');
 state.inventory.value='created-asc';state.wardrobe.value='price-desc';state.owner.value='alice';expect(state.inventory.value).toBe('date-desc');expect(state.wardrobe.value).toBe('name-asc');state.owner.value='bob';expect(state.inventory.value).toBe('created-asc');expect(state.wardrobe.value).toBe('price-desc');
});
it('rejects invalid or page-incompatible saved sorting',()=>{
 localStorage.setItem('family-stock:sort:alice:inventory','price-desc');localStorage.setItem('family-stock:sort:alice:expiry','created-desc');localStorage.setItem('family-stock:sort:alice:wardrobe','invalid');
 const state=preferences();expect(state.inventory.value).toBe('name-asc');expect(state.expiry.value).toBe('date-asc');expect(state.wardrobe.value).toBe('created-desc');
});
it('keeps sorting usable when browser storage is unavailable',()=>{
 vi.spyOn(Storage.prototype,'getItem').mockImplementation(()=>{throw Error('disabled');});vi.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw Error('disabled');});const state=preferences();expect(state.inventory.value).toBe('name-asc');expect(()=>{state.inventory.value='created-desc';state.wardrobe.value='price-desc';}).not.toThrow();expect(state.inventory.value).toBe('created-desc');
});

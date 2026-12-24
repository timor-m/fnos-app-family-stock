import {afterEach,expect,it} from 'vitest';
import {mount,DOMWrapper} from '@vue/test-utils';
import ItemPhoto from '../../packages/ui/src/components/ItemPhoto.vue';
import StockCard from '../../packages/ui/src/components/StockCard.vue';
const wrappers:ReturnType<typeof mount>[]=[];
afterEach(()=>{wrappers.splice(0).forEach(w=>w.unmount());document.body.innerHTML='';});
it('opens the original photo from a record-only card without opening inventory operations',async()=>{
 const wrapper=mount(StockCard,{props:{item:{batchId:'key',productId:'key',name:'钥匙',quantity:1,unit:'把',categoryKey:'tool',categoryName:'工具',trackingMode:'record',coverImageId:'photo',coverImageUrl:'/api/media/photo?variant=thumb',locationName:'书桌抽屉',expirationDate:null,daysRemaining:null} as any},global:{stubs:{Teleport:false}}});wrappers.push(wrapper);
 expect(wrapper.find('[aria-label^="标记"]').exists()).toBe(false);expect(wrapper.text()).not.toContain('补货');
 await wrapper.get('[aria-label="查看 钥匙 照片"]').trigger('click');expect(wrapper.emitted('operate')).toBeUndefined();
 const modal=new DOMWrapper(document.body);
 const original=modal.get('img[alt="钥匙 原图"]');expect(original.attributes('src')).not.toContain('variant=thumb');
 await modal.get('[aria-label="放大照片"]').trigger('click');expect(modal.get('.item-photo-tools').text()).toContain('150%');expect(original.attributes('style')).toContain('150%');
 expect(wrapper.emitted('operate')).toBeUndefined();await modal.get('[aria-label="关闭"]').trigger('click');expect(modal.find('[role=dialog]').exists()).toBe(false);
});
it('shows a recoverable error when the original photo cannot load',async()=>{
 const wrapper=mount(ItemPhoto,{props:{mediaId:'photo',thumbnail:'/api/media/photo?variant=thumb',name:'照片'},global:{stubs:{Teleport:false}}});wrappers.push(wrapper);
 await wrapper.get('button').trigger('click');const modal=new DOMWrapper(document.body);await modal.get('img[alt="照片 原图"]').trigger('error');expect(modal.get('[role=alert]').text()).toContain('无法加载');
});

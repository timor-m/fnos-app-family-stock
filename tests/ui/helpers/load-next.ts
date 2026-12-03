import {flushPromises,type VueWrapper} from '@vue/test-utils';
import ListPagination from '../../../packages/ui/src/components/ListPagination.vue';

// The observer interaction itself is covered in list-pagination.test.ts.
export async function loadNext(wrapper:VueWrapper,label?:string){
  const list=wrapper.findAllComponents(ListPagination).find(list=>!label||list.props('label')===label);
  if(!list)throw Error(`Missing load-more list: ${label}`);
  list.vm.$emit('update:page',list.props('page')+1);
  await flushPromises();
}

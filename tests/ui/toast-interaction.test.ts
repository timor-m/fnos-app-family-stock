import {afterEach,expect,it,vi} from 'vitest';
import {useToast} from '../../packages/ui/src/composables/useToast';
const api=useToast();
afterEach(()=>{api.clearToast();vi.useRealTimers();});

it('preserves remaining time until both hover and keyboard focus have left',()=>{
 vi.useFakeTimers();
 api.showToast('已用完','success',{actionLabel:'撤销',durationMs:10000});
 vi.advanceTimersByTime(8000);
 api.pauseToast('hover');
 api.pauseToast('focus');
 api.resumeToast('hover');
 vi.advanceTimersByTime(12000);
 expect(api.toast.value?.actionLabel).toBe('撤销');
 api.resumeToast('focus');
 vi.advanceTimersByTime(1999);
 expect(api.toast.value).not.toBeNull();
 vi.advanceTimersByTime(1);
 expect(api.toast.value).toBeNull();
});

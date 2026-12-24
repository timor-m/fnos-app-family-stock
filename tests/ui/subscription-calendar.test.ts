import {afterEach,describe,expect,it,vi} from 'vitest';
import {mount} from '@vue/test-utils';
import SubscriptionCalendar from '../../packages/ui/src/components/SubscriptionCalendar.vue';
import {calendarGrid,entriesForMonth,monthSummary,paymentDatesInMonth,shiftMonth,swipeMonthDelta} from '../../packages/ui/src/utils/subscription-calendar';
vi.mock('../../packages/ui/src/utils/api',()=>({request:vi.fn(),apiUrl:(path:string)=>'/api/'+path}));

const item=(extra:Record<string,unknown>={})=>({id:'sub-a',familyId:'family',name:'视频会员',amountCents:2990,currency:'CNY',cycle:'monthly',nextPaymentDate:'2026-12-15',platformUrl:'',cancelUrl:'',notes:'',status:'active',hasLogo:false,logoVersion:'',version:1,...extra}) as any;
const wrappers:ReturnType<typeof mount>[]=[];
afterEach(()=>{wrappers.splice(0).forEach(wrapper=>wrapper.unmount());});

describe('subscription calendar date logic',()=>{
  it('builds a Monday-first grid across month boundaries',()=>{
    // 2026-12-01 is a Tuesday, so the grid starts Monday 2026-11-30.
    const cells=calendarGrid(2026,12);
    expect(cells[0]).toEqual({date:'2026-11-30',day:30,inMonth:false});
    expect(cells[1]).toEqual({date:'2026-12-01',day:1,inMonth:true});
    expect(cells.length%7).toBe(0);
    expect(cells.at(-1)!.date>='2026-12-31').toBe(true);
    // February 2027 starts on a Monday and has 28 days: exactly 4 weeks.
    const feb=calendarGrid(2027,2);
    expect(feb).toHaveLength(28);
    expect(feb[0].date).toBe('2027-02-01');
    expect(shiftMonth(2026,12,1)).toEqual({year:2027,month:1});
    expect(shiftMonth(2027,1,-1)).toEqual({year:2026,month:12});
  });

  it('projects monthly, quarterly, yearly and weekly cycles like the server forecast',()=>{
    const monthly=item({nextPaymentDate:'2026-12-15'});
    expect(paymentDatesInMonth(monthly,2026,12)).toEqual(['2026-12-15']);
    expect(paymentDatesInMonth(monthly,2027,3)).toEqual(['2027-03-15']);
    expect(paymentDatesInMonth(monthly,2026,11)).toEqual([]); // no backfill before nextPaymentDate
    const quarterly=item({cycle:'quarterly',nextPaymentDate:'2026-11-10'});
    expect(paymentDatesInMonth(quarterly,2026,12)).toEqual([]);
    expect(paymentDatesInMonth(quarterly,2027,2)).toEqual(['2027-02-10']);
    const yearly=item({cycle:'yearly',nextPaymentDate:'2026-06-01'});
    expect(paymentDatesInMonth(yearly,2027,6)).toEqual(['2027-06-01']);
    expect(paymentDatesInMonth(yearly,2027,7)).toEqual([]);
    const weekly=item({cycle:'weekly',nextPaymentDate:'2026-12-01'});
    expect(paymentDatesInMonth(weekly,2026,12)).toEqual(['2026-12-01','2026-12-08','2026-12-15','2026-12-22','2026-12-29']);
    expect(paymentDatesInMonth(weekly,2027,1)).toEqual(['2027-01-05','2027-01-12','2027-01-19','2027-01-26']);
  });

  it('clamps month-end anchors and recovers them after a clamped month',()=>{
    const jan31=item({nextPaymentDate:'2027-01-31',renewalDate:'2027-02-28'});
    expect(paymentDatesInMonth(jan31,2027,2)).toEqual(['2027-02-28']);
    expect(paymentDatesInMonth(jan31,2027,3)).toEqual(['2027-03-31']);
    expect(paymentDatesInMonth(jan31,2027,4)).toEqual(['2027-04-30']);
    // After renewing, nextPaymentDate is the clamped Feb 28 but renewalDate
    // reveals the original 31st anchor.
    const feb28=item({nextPaymentDate:'2027-02-28',renewalDate:'2027-03-31'});
    expect(paymentDatesInMonth(feb28,2027,3)).toEqual(['2027-03-31']);
    const leap=item({cycle:'yearly',nextPaymentDate:'2028-02-29',renewalDate:'2029-02-28'});
    expect(paymentDatesInMonth(leap,2029,2)).toEqual(['2029-02-28']);
    expect(paymentDatesInMonth(leap,2032,2)).toEqual(['2032-02-29']);
  });

  it('excludes cancelled and lifetime subscriptions and does not project manual trials',()=>{
    expect(paymentDatesInMonth(item({status:'cancelled'}),2026,12)).toEqual([]);
    expect(paymentDatesInMonth(item({cycle:'lifetime',nextPaymentDate:null}),2026,12)).toEqual([]);
    const trial=item({isTrial:true,autoRenew:false,nextPaymentDate:'2026-12-20'});
    expect(paymentDatesInMonth(trial,2026,12)).toEqual(['2026-12-20']);
    expect(paymentDatesInMonth(trial,2027,1)).toEqual([]);
    const autoTrial=item({isTrial:true,autoRenew:true,nextPaymentDate:'2026-12-20'});
    expect(paymentDatesInMonth(autoTrial,2027,1)).toEqual(['2027-01-20']);
  });

  it('groups same-day subscriptions and separates remaining from overdue totals',()=>{
    const rows=[
      item({id:'a',name:'甲',amountCents:1000,nextPaymentDate:'2026-12-10'}),
      item({id:'b',name:'乙',amountCents:2000,nextPaymentDate:'2026-12-10'}),
      item({id:'c',name:'丙',amountCents:500,currency:'USD',nextPaymentDate:'2026-12-10'}),
      item({id:'d',name:'逾期',amountCents:700,nextPaymentDate:'2026-12-01'}),
      item({id:'e',name:'上月逾期',amountCents:900,nextPaymentDate:'2026-11-15'})
    ];
    const byDate=entriesForMonth(rows,2026,12,'2026-12-05');
    expect(byDate.get('2026-12-10')!.map(entry=>entry.item.id)).toEqual(['b','a','c']);
    expect(byDate.get('2026-12-01')![0].overdue).toBe(true);
    // The November-overdue monthly subscription still projects a December
    // occurrence, matching the server forecast.
    expect(byDate.get('2026-12-15')!.map(entry=>entry.item.id)).toEqual(['e']);
    const summary=monthSummary(rows,2026,12,'2026-12-05');
    expect(summary.totals).toEqual([{currency:'CNY',amountCents:4600},{currency:'USD',amountCents:500}]);
    expect(summary.remainingTotals).toEqual([{currency:'CNY',amountCents:3900},{currency:'USD',amountCents:500}]);
    expect(summary.count).toBe(5);
    expect(summary.remainingCount).toBe(4);
    expect(summary.overdueCount).toBe(2);
  });
});

describe('SubscriptionCalendar component',()=>{
  const today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'});
  const [year,month]=[Number(today.slice(0,4)),Number(today.slice(5,7))];
  const onDay=(day:number)=>`${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`;

  it('renders icons with a +N overflow, filters the upcoming list by day and emits selection',async()=>{
    const rows=[
      item({id:'a',name:'甲会员',amountCents:9990,nextPaymentDate:onDay(10),hasLogo:true}),
      item({id:'b',name:'乙会员',nextPaymentDate:onDay(10)}),
      item({id:'c',name:'丙会员',nextPaymentDate:onDay(10)}),
      item({id:'d',name:'丁会员',nextPaymentDate:onDay(12)})
    ];
    const wrapper=mount(SubscriptionCalendar,{props:{items:rows}});
    wrappers.push(wrapper);
    expect(wrapper.text()).toContain('本月剩余应付');
    const cell=wrapper.get(`[aria-label^="${onDay(10)}"]`);
    expect(cell.findAll('.calendar-icon')).toHaveLength(2);
    expect(cell.text()).toContain('+1');
    expect(cell.find('img').attributes('src')).toContain('subscriptions/a/logo');
    await cell.trigger('click');
    expect(wrapper.find('.calendar-upcoming').text()).toContain(`${onDay(10)} 续费`);
    expect(wrapper.findAll('.calendar-row')).toHaveLength(3);
    await wrapper.findAll('.calendar-row')[0].trigger('click');
    expect(wrapper.emitted('selectItem')).toHaveLength(1);
    await wrapper.get('[aria-label="下个月"]').trigger('click');
    expect(wrapper.text()).toContain('预计应付');
    expect(wrapper.find('.calendar-today').exists()).toBe(true);
  });

  it('decides month changes from swipe direction, distance and vertical dominance',()=>{
    expect(swipeMonthDelta(-80,4)).toBe(1); // drag left -> next month
    expect(swipeMonthDelta(80,-4)).toBe(-1); // drag right -> previous month
    expect(swipeMonthDelta(-30,2)).toBe(0); // too short: rebound
    expect(swipeMonthDelta(-80,90)).toBe(0); // mostly vertical: page scroll
    expect(swipeMonthDelta(0,0)).toBe(0);
  });

  it('switches months with arrow keys and drag, without toggling the day under the pointer',async()=>{
    const wrapper=mount(SubscriptionCalendar,{props:{items:[item({id:'a',name:'甲会员',nextPaymentDate:onDay(10)})]}});
    wrappers.push(wrapper);
    const drag=wrapper.get('.calendar-drag');
    expect(drag.attributes('tabindex')).toBe('0');
    await drag.trigger('keydown',{key:'ArrowRight'});
    expect(wrapper.text()).toContain('预计应付');
    await drag.trigger('keydown',{key:'ArrowLeft'});
    expect(wrapper.text()).toContain('本月剩余应付');
    // A long leftward drag on a day cell switches month and suppresses its click.
    const cell=wrapper.get(`[aria-label^="${onDay(10)}"]`);
    await cell.trigger('pointerdown',{pointerId:1,clientX:300,clientY:100,button:0});
    await cell.trigger('pointermove',{pointerId:1,clientX:210,clientY:104});
    await cell.trigger('pointerup',{pointerId:1,clientX:210,clientY:104});
    await cell.trigger('click');
    expect(wrapper.text()).toContain('预计应付');
    expect(wrapper.find('.calendar-upcoming').text()).not.toContain(`${onDay(10)} 续费`);
    // A short drag rebounds: month stays, and the following click still selects.
    await drag.trigger('keydown',{key:'ArrowLeft'});
    const cellAgain=wrapper.get(`[aria-label^="${onDay(10)}"]`);
    await cellAgain.trigger('pointerdown',{pointerId:2,clientX:300,clientY:100,button:0});
    await cellAgain.trigger('pointermove',{pointerId:2,clientX:282,clientY:102});
    await cellAgain.trigger('pointerup',{pointerId:2,clientX:282,clientY:102});
    expect(wrapper.text()).toContain('本月剩余应付');
  });

  it('lays out total, calendar board and upcoming as separate regions for the desktop two-column grid',()=>{
    const wrapper=mount(SubscriptionCalendar,{props:{items:[item({id:'a',name:'甲会员',nextPaymentDate:onDay(10)})]}});
    wrappers.push(wrapper);
    const layout=wrapper.get('.calendar-layout');
    // DOM order keeps the mobile stack: headline total, calendar, list.
    expect([...layout.element.children].map(el=>el.className)).toEqual(['calendar-total','calendar-board','calendar-upcoming']);
    expect(wrapper.get('.calendar-board .calendar-grid').exists()).toBe(true);
    expect(wrapper.get('.calendar-board .calendar-rings').findAll('i')).toHaveLength(9);
    expect(wrapper.get('.calendar-total').text()).toContain('本月剩余应付');
    expect(wrapper.get('.calendar-upcoming').text()).toContain('即将续费');
  });

  it('previews three upcoming renewals on mobile and expands on demand',async()=>{
    const rows=[1,2,3,4,5].map(n=>item({id:`p${n}`,name:`预览会员${n}`,nextPaymentDate:onDay(Math.min(28,Number(today.slice(8,10))+n))}));
    const wrapper=mount(SubscriptionCalendar,{props:{items:rows}});
    wrappers.push(wrapper);
    const previewRows=wrapper.findAll('.calendar-row');
    expect(previewRows.length).toBeGreaterThan(3);
    // Rows beyond the third carry the mobile-only preview hiding class.
    expect(previewRows.slice(0,3).every(row=>!row.classes().includes('preview-hidden'))).toBe(true);
    expect(previewRows.slice(3).every(row=>row.classes().includes('preview-hidden'))).toBe(true);
    const expand=wrapper.get('.calendar-expand');
    expect(expand.attributes('aria-expanded')).toBe('false');
    expect(expand.text()).toContain('查看全部');
    await expand.trigger('click');
    expect(wrapper.get('.calendar-expand').attributes('aria-expanded')).toBe('true');
    expect(wrapper.findAll('.calendar-row.preview-hidden')).toHaveLength(0);
    await wrapper.get('.calendar-expand').trigger('click');
    expect(wrapper.findAll('.calendar-row.preview-hidden').length).toBeGreaterThan(0);
  });

  it('marks overdue subscriptions distinctly',()=>{
    const past=new Date(Date.parse(`${today}T00:00:00Z`)-86400000).toISOString().slice(0,10);
    const wrapper=mount(SubscriptionCalendar,{props:{items:[item({id:'late',name:'逾期会员',nextPaymentDate:past})]}});
    wrappers.push(wrapper);
    expect(wrapper.text()).toContain('1 笔已逾期未确认');
    if(past.slice(0,7)===today.slice(0,7)){
      expect(wrapper.find('.calendar-icon.overdue').exists()).toBe(true);
      expect(wrapper.find('.calendar-upcoming').text()).toContain('已逾期');
    }
  });
});

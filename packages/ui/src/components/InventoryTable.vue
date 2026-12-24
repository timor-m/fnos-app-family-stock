<script setup lang="ts">
import {inventoryExpiry} from '../utils/inventory-presentation';
import { CalendarDays, CheckCheck, MapPin, Minus, MoreHorizontal, PackageOpen } from "@lucide/vue";
import type { InventoryItem } from "../types/api";

defineProps<{
  items: InventoryItem[];
  filtered?: boolean;
  showExpiryFirst?: boolean;
  showActions?: boolean;
  quickActionBusyId?: string;
}>();

defineEmits<{
  operate: [item: InventoryItem];
  "quick-consume": [item: InventoryItem, mode: "one" | "all"];
}>();

function formatQuantity(value: number) {
  return new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 }).format(value);
}

function formatDate(value: string | null) {
  if (!value) {
    return "未设置期限";
  }

  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date(`${value}T00:00:00`));
}

function expiryLabel(days: number | null) {
  if (days === null) {
    return "未设置";
  }
  if (days < 0) {
    return `已过期 ${Math.abs(days)} 天`;
  }
  if (days === 0) {
    return "今天到期";
  }
  return `${days} 天后`;
}

function expiryClass(days: number | null) {
  if (days === null) {
    return "neutral";
  }
  if (days < 0) {
    return "danger";
  }
  if (days <= 7) {
    return "warning";
  }
  return "notice";
}

function productSubtitle(item: InventoryItem) {
  return [item.medicineGenericName ? `通用名：${item.medicineGenericName}` : null,item.brand, item.specification].filter(Boolean).join(" · ");
}

function locationLabel(item: InventoryItem) {
  return [item.locationName, item.storagePlaceName].filter(Boolean).join(' · ') || '未设置位置';
}
</script>

<template>
  <div v-if="!items.length" class="empty-state" role="status">
    <span class="empty-state-icon"><PackageOpen :size="25" aria-hidden="true" /></span>
    <strong>{{ filtered ? "没有匹配的库存" : "暂无库存记录" }}</strong>
    <span v-if="filtered">换个词，或清掉搜索</span>
    <span v-else>录入物品后，每次入库的数量和期限会显示在这里。</span>
  </div>

  <div v-else class="inventory-table-wrap">
    <table class="inventory-table">
      <thead>
        <tr>
          <th>商品</th>
          <th>{{ showExpiryFirst ? "到期状态" : "品类" }}</th>
          <th>存放位置</th>
          <th>库存</th>
          <th>{{ showExpiryFirst ? "品类" : "到期日期" }}</th>
          <th v-if="showActions" class="action-heading">操作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="item in items" :key="item.batchId">
          <td class="product-cell" data-label="商品">
            <div class="table-product">
              <span class="table-symbol">
                <img v-if="item.coverImageUrl" :src="item.coverImageUrl" :alt="item.name" loading="lazy" />
                <template v-else>{{ item.name.slice(0, 1) }}</template>
              </span>
              <div>
                <strong>{{ item.name }}</strong>
                <small v-if="productSubtitle(item)">{{ productSubtitle(item) }}</small>
                <small v-if="item.stockedByName || item.stockedByUserId" class="stocked-by">
                  入库：{{ item.stockedByName || item.stockedByUserId }}
                </small>
              </div>
            </div>
          </td>
          <td v-if="showExpiryFirst" class="expiry-cell" data-label="到期状态">
            <CalendarDays class="inventory-cell-icon" :size="12" aria-hidden="true" :title="inventoryExpiry(item).label" />
            <span :class="['status-chip', expiryClass(item.daysRemaining)]">
              {{ expiryLabel(item.daysRemaining) }}
            </span>
            <small class="cell-subtitle">{{ inventoryExpiry(item).label }} · {{ formatDate(inventoryExpiry(item).date) }}</small>
          </td>
          <td v-else class="category-cell" data-label="品类">{{ item.categoryName || '未设置品类' }}</td>
          <td class="location-cell" data-label="存放位置">
            <MapPin class="inventory-cell-icon" :size="12" aria-hidden="true" />
            <span :title="locationLabel(item)">{{ locationLabel(item) }}</span>
          </td>
          <td class="quantity-cell" data-label="库存">
            <strong class="stock-amount">{{ formatQuantity(item.medicine?.configured?item.medicine.quantity:item.quantity) }} {{ item.medicine?.configured?item.medicine.unit:item.unit }}</strong>
            <div v-if="item.asset?.managed" class="package-state"><span>{{item.asset.deviceNumber}} · {{item.asset.warranty.label}}</span></div>
            <div v-else-if="item.categoryKey==='medicine'" class="package-state">
              <template v-if="item.medicine?.configured"><span>{{ item.medicine.openedCount }} 个已开封 · {{ item.medicine.sealedCount }} 个确认未开封</span><span v-if="item.medicine.unknownCount">{{ item.medicine.unknownCount }} 个未记录开封</span><span v-if="item.medicine.unknownExpiryCount">部分期限待核对</span></template>
              <span v-else>待确认实际包装</span>
            </div>
          </td>
          <td v-if="showExpiryFirst" class="category-cell" data-label="品类">{{ item.categoryName || '未设置品类' }}</td>
          <td v-else class="expiry-cell" :data-label="inventoryExpiry(item).label">
            <CalendarDays class="inventory-cell-icon" :size="12" aria-hidden="true" :title="inventoryExpiry(item).label" />
            <span :class="item.daysRemaining !== null ? ['date-status', expiryClass(item.daysRemaining)] : ''">
              {{ formatDate(inventoryExpiry(item).date) }}
            </span>
          </td>
          <td v-if="showActions" class="action-cell" data-label="操作">
            <div class="row-actions">
              <button
                v-if="item.categoryKey !== 'medicine' && !item.asset?.managed && item.quantity > 1"
                class="quick-action-btn"
                type="button"
                :disabled="quickActionBusyId === item.batchId"
                :title="`快捷消耗 1 ${item.unit}`"
                @click="$emit('quick-consume', item, 'one')"
              >
                <Minus :size="13" />1
              </button>
              <button
                v-if="item.categoryKey !== 'medicine' && !item.asset?.managed"
                class="quick-action-btn finish"
                type="button"
                :disabled="quickActionBusyId === item.batchId"
                :title="`标记 ${item.name} 已用完`"
                @click="$emit('quick-consume', item, 'all')"
              >
                <CheckCheck :size="13" />用完
              </button>
              <button
                class="row-action"
                :class="{ 'medicine-use-entry': item.categoryKey === 'medicine' }"
                type="button"
                :disabled="quickActionBusyId === item.batchId"
                :aria-label="`${item.categoryKey === 'medicine' ? '药品详情' : item.asset?.managed ? '设备详情' : '物品详情'} ${item.name}`"
                :title="`查看 ${item.name} 详情`"
                @click="$emit('operate', item)"
              >
                <span v-if="item.categoryKey === 'medicine'">{{ item.daysRemaining !== null && item.daysRemaining < 0 ? '核对 / 清理' : '记录使用' }}</span><MoreHorizontal v-else :size="18" />
              </button>
            </div>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

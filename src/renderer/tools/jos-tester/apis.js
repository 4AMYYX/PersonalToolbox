/**
 * 京东无界（JOS / SP-API）接口目录。
 * 新增接口只需在 APIS 里追加一项，页面下拉框与示例报文会自动出现。
 */

export const DOMAINS = {
  prod: { id: 'prod', label: '正式', url: 'https://api-cn.jd.com/rest' },
  pre: { id: 'pre', label: '预发', url: 'https://api-cn-pre.jd.com/rest' }
};

export const METHODS = ['POST', 'GET', 'PUT', 'PATCH', 'DELETE'];

const WAYBILL_SAMPLE = `{
  "waybillDTO": {
    "providerCode": "ZTO",
    "branchCode": "872081",
    "waybillCount": 1,
    "needGuarantee": false,
    "guaranteeMoney": 0,
    "receiveTimeType": 0,
    "shouldPayMoney": 0,
    "expressPayMethod": "1",
    "payType": 0,
    "orderType": 1,
    "salePlatform": "0010001",
    "venderOrderNo": "SOYN26111300011",
    "platformOrderNo": "3681478008672937",
    "orderFulfillmentMode": 1,
    "shipmentOrigin": 0,
    "goodsName": "快递",
    "weight": 1,
    "volume": 1,
    "fromAddress": {
      "address": "云南省昆明市官渡区昆明经济技术开发区示例地址",
      "provinceName": "云南省",
      "cityName": "昆明市",
      "countyName": "官渡区",
      "townName": "昆明经济技术开发区",
      "contact": "示例联系人",
      "phone": "4000000000",
      "mobile": "4000000000"
    },
    "toAddress": {
      "provinceName": "云南省",
      "cityName": "昆明市",
      "countyName": "盘龙区",
      "oaid": "请替换为真实的加密收件人信息"
    }
  }
}`;

const PRINT_SAMPLE = `{
  "providerCode": "JD",
  "requestId": "d553f7a1-a0f2-4b00-92b4-1975f3b5a45e",
  "parameters": {
    "key": "ewCustomerCode",
    "value": "010K123456"
  },
  "waybillPrintDataList": [
    {
      "popFlag": 1,
      "orderId": 3681478008672937,
      "jdWaybillCode": "JDV009104311208"
    }
  ]
}`;

export const APIS = [
  {
    id: 'postWaybill',
    name: '获取运单号',
    method: 'POST',
    suffix: 'sp-order/v0/waybills',
    sample: WAYBILL_SAMPLE,
    hint: 'postWaybill · 下运单取号',
    description: '传入 waybillDTO，返回可用的运单号。'
  },
  {
    id: 'batchPostWaybillPrintData',
    name: '获取运单打印数据',
    method: 'POST',
    suffix: 'sp-order/v0/waybill-print-datas/batch',
    sample: PRINT_SAMPLE,
    hint: 'batchPostWaybillPrintData · 批量取密文面单',
    description: '批量获取运单的密文打印数据，响应体积可能较大。'
  }
];

export function getApi(id) {
  return APIS.find((api) => api.id === id) || APIS[0];
}

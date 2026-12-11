/**
 * 京东 SP-API 平台（JOS）接口目录。
 * 新增接口只需在 APIS 里追加一项，页面下拉框与示例报文会自动出现。
 */

export const DOMAINS = {
  prod: { id: 'prod', label: '正式', url: 'https://api-cn.jd.com/rest' },
  pre: { id: 'pre', label: '预发', url: 'https://api-cn-pre.jd.com/rest' }
};

export const METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'HEAD', 'PATCH', 'TRACE'];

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
    apiName: 'postWaybill',
    name: '获取运单号',
    method: 'POST',
    suffix: 'sp-order/v0/waybills',
    sample: WAYBILL_SAMPLE,
    hint: 'postWaybill · 下运单取号',
    description: '传入 waybillDTO，返回可用的运单号。',
    docsUrl: 'https://open.jd.com/v2/#/doc/api?apiCateId=200356&apiId=100444&apiName=postWaybill&gwType=1',
    requestBody: true,
    requestBodyRequired: true,
    requestBodyMode: 'json',
    paramsLocation: 'body',
    supportsCustomMethod: true,
    supportsCustomSuffix: true
  },
  {
    id: 'batchPostWaybillPrintData',
    apiName: 'batchPostWaybillPrintData',
    name: '获取运单打印数据',
    method: 'POST',
    suffix: 'sp-order/v0/waybill-print-datas/batch',
    sample: PRINT_SAMPLE,
    hint: 'batchPostWaybillPrintData · 批量取密文面单',
    description: '批量获取运单的密文打印数据，响应体积可能较大。',
    docsUrl: 'https://open.jd.com/v2/#/doc/api?apiCateId=200356&apiId=100462&apiName=batchPostWaybillPrintData&gwType=1',
    requestBody: true,
    requestBodyRequired: true,
    requestBodyMode: 'json',
    paramsLocation: 'body',
    supportsCustomMethod: true,
    supportsCustomSuffix: true
  },
  {
    id: 'listContractCarrierOutlets',
    apiName: 'listContractCarrierOutlets',
    name: '获取签约网点信息',
    method: 'GET',
    suffix: 'sp-order/v0/contract-carrier-outlets',
    sample: '{}',
    hint: 'listContractCarrierOutlets · 查询签约承运商网点',
    description: '按查询条件获取当前商家可用的签约承运商网点信息；GET 参数通过查询参数传递。',
    docsUrl: 'https://open.jd.com/v2/#/doc/api?apiCateId=200356&apiId=100454&apiName=listContractCarrierOutlets&gwType=1',
    requestBody: false,
    requestBodyRequired: false,
    requestBodyMode: 'none',
    paramsLocation: 'query',
    supportsCustomMethod: true,
    supportsCustomSuffix: true
  },
  {
    id: 'listCarriers',
    apiName: 'listCarriers',
    name: '获取全量承运商',
    method: 'GET',
    suffix: 'sp-order/v0/carriers',
    sample: '{}',
    hint: 'listCarriers · 查询承运商目录',
    description: '获取京东 SP-API 平台支持的全量承运商信息；GET 参数通过查询参数传递。',
    docsUrl: 'https://open.jd.com/v2/#/doc/api?apiCateId=200356&apiId=100455&apiName=listCarriers&gwType=1',
    requestBody: false,
    requestBodyRequired: false,
    requestBodyMode: 'none',
    paramsLocation: 'query',
    supportsCustomMethod: true,
    supportsCustomSuffix: true
  },
  {
    id: 'listPrintTemplates',
    apiName: 'listPrintTemplates',
    name: '获取打印模板列表',
    method: 'GET',
    suffix: 'sp-order/v0/print-templates',
    sample: '{}',
    hint: 'listPrintTemplates · 查询打印模板',
    description: '按承运商等查询条件获取可用打印模板列表；GET 参数通过查询参数传递。',
    docsUrl: 'https://open.jd.com/v2/#/doc/api?apiCateId=200356&apiId=100463&apiName=listPrintTemplates&gwType=1',
    requestBody: false,
    requestBodyRequired: false,
    requestBodyMode: 'none',
    paramsLocation: 'query',
    supportsCustomMethod: true,
    supportsCustomSuffix: true
  }
];

export function getApi(id) {
  return APIS.find((api) => api.id === id);
}

import { Context, Service, ServiceSchema } from 'moleculer';
import Parser from 'rss-parser';

import { fromShortDate, makeShortDate } from '../utils/date.js';
import { defineSettings } from '../utils/index.js';

// Actions types
export type SearchContractsInfoRequest = {
    fromDate?: string | number | Date;
    toDate?: string | number | Date;
    regNum?: string;
    contractNumber?: string;
    supplier?: string;
};

export type SearchContractsInfoResponse = {
    regNum: string;
    contractNumber: string;
    contractDate: Date;
    client: string;
    price: number;
    currency: string;
    status: ContractStatus;
    invalidated: boolean;
    publishedAt: Date;
    updatedAt: Date;
    url: string;
}[];

export type SearchOrdersInfoRequest = {
    fromDate: string | number | Date;
    toDate: string | number | Date;
    contractNumber?: string;
    participant?: string;
};

export type SearchOrdersInfoResponse = Array<{
    url: string | undefined;
    publishedAt: Date | undefined;
    updatedAt: Date | undefined;
    orderType: string;
    orderNum: string;
    customer: string | undefined;
    stage: string | undefined;
    IKZ: string | undefined;
    purchaseObject: string | undefined;
    fzType: string | undefined;
    initialPrice: string | undefined;
    currency: string | undefined;
    content: Map<string, string>;
}>;

enum RSSType {
    Contract,
    Order,
}

enum ContractStatus {
    Execution = 'EXECUTION',
    ExecutionTerminated = 'EXECUTION_TERMINATED',
    ExecutionCompleted = 'EXECUTION_COMPLETED',
    Invalidated = 'INVALIDATED',
    Unknown = 'UNKNOWN',
}

const settings = defineSettings({
    baseUrl: 'https://zakupki.gov.ru/',
    rss: {
        contract: '/epz/contract/search/rss',
        order: '/epz/order/extendedsearch/rss.html',
    },
});

// Вывел константы с параметрами по умолчанию отдельно

const DEFAULT_CONTRACT_PARAMS = {
    morphology: 'on',
    fz44: 'on',
    contractStageList_0: 'on',
    contractStageList_1: 'on',
    contractStageList_2: 'on',
    contractStageList_3: 'on',
    contractStageList: '0,1,2,3',
    sortBy: 'UPDATE_DATE',
    pageNumber: '1',
    sortDirection: 'true',
    recordsPerPage: '_200',
    showLotsInfoHidden: 'false',
};
 
const DEFAULT_ORDER_PARAMS = {
    morphology: 'on',
    sortDirection: 'false',
    showLotsInfoHidden: 'false',
    sortBy: 'PUBLISH_DATE',
    fz44: 'on',
    fz223: 'on',
    af: 'on',
    ca: 'on',
    pc: 'on',
    pa: 'on',
    currencyIdGeneral: '-1',
    OrderPlacementSmallBusinessSubject: 'on',
    OrderPlacementRnpData: 'on',
    OrderPlacementExecutionRequirement: 'on',
    orderPlacement94_0: '0',
    orderPlacement94_1: '0',
    orderPlacement94_2: '0',
};

// Создаём сервис как обычный Moleculer ServiceSchema
const ZakupkiRSSService: ServiceSchema = {
    name: 'zakupki-rss',
    settings,
    actions: {
        searchContractsInfo: {
            async handler(ctx: Context<SearchContractsInfoRequest>): Promise<SearchContractsInfoResponse> {
                const searchParams = new URLSearchParams(DEFAULT_CONTRACT_PARAMS);

                // Убрал двойну проверку т.к если 'fromDate' in ctx.params == false, то ctx.params.fromDate тоже будет false, и наоборот

                if (ctx.params.fromDate) {
                    searchParams.set('updateDateFrom', makeShortDate(ctx.params.fromDate as Date));
                }
                if (ctx.params.toDate) {
                    searchParams.set('updateDateFrom', makeShortDate(ctx.params.toDate as Date)); // updateDateTo?
                }
                if (ctx.params.regNum) {
                    searchParams.set('searchString', ctx.params.regNum);
                }
                if (ctx.params.contractNumber) {
                    searchParams.set('contractInputNameContractNumber', ctx.params.contractNumber);
                }
                if (ctx.params.supplier) {
                    searchParams.set('supplierTitle', ctx.params.supplier);
                }

                const result = await fetchRSS(RSSType.Contract, searchParams);

                const contracts = [];
                for (const item of result) {
                    if (!item.contentSnippet || !item.title) continue;

                    const content = parseContent(item.contentSnippet);
                    const foundResult = content.get('Найденный результат');
                    if (!foundResult) continue;

                    const regNum = item.title.replace('№', '').trim();
                    const [contractNumber, contractDate] = foundResult.get('Контракт №').split(' от ');
                    const price = foundResult.get('Цена контракта');
                    const invalidated = foundResult.get('Контракт признан недействительным')?.toLowerCase() !== 'нет';
                    const published = foundResult.get('Размещено');
                    const updated = foundResult.get('Обновлено');

                    const link =
                        item.link || `/epz/contract/contractCard/common-info.html?reestrNumber=${regNum}`;

                    contracts.push({
                        regNum,
                        contractNumber,
                        contractDate: fromShortDate(contractDate),
                        client: foundResult.get('Заказчик'),
                        price: parseFloat(price.replace(/\s/g, '').replace(',', '.')),
                        currency: foundResult.get('Валюта'),
                        status: parseContractStatus(foundResult.get('Статус контракта')),
                        invalidated,
                        publishedAt: item.isoDate ? new Date(item.isoDate) : fromShortDate(published),
                        updatedAt: updated ? fromShortDate(updated) : undefined,
                        url: new URL(link, settings.baseUrl).toString(),
                    });
                }

                return contracts;
            },
        },
        searchOrdersInfo: {
            async handler(ctx: Context<SearchOrdersInfoRequest>): Promise<SearchOrdersInfoResponse> {
                const searchParams = new URLSearchParams(DEFAULT_ORDER_PARAMS);

                if (ctx.params.participant) searchParams.set('participantName', ctx.params.participant);
                if (ctx.params.fromDate) searchParams.set('updateDateFrom', makeShortDate(ctx.params.fromDate));
                if (ctx.params.toDate) searchParams.set('updateDateTo', makeShortDate(ctx.params.toDate));

                try {
                    const items = await fetchRSS(RSSType.Order, searchParams);

                    const orders = [];
                    for (const item of items) {
                        if (item.contentSnippet) {
                            const content = parseContent(item.contentSnippet);
                            const updated = content.get('Обновлено');
                            const [orderType, orderNum] = item.title?.split('№') || ['', ''];

                            orders.push({
                                url: item.link,
                                publishedAt: item.isoDate ? new Date(item.isoDate) : undefined,
                                updatedAt: updated ? fromShortDate(updated) : undefined,
                                orderType: orderType.trim(),
                                orderNum: orderNum.trim(),
                                customer: content.get('Наименование Заказчика'),
                                stage: content.get('Этап размещения'),
                                IKZ: content.get('Идентификационный код закупки (ИКЗ)'),
                                purchaseObject: content.get('Наименование объекта закупки'),
                                fzType: content.get('Размещение выполняется по'),
                                initialPrice: content.get('Начальная цена контракта'),
                                currency: '',
                                content,
                            });
                        }
                    }

                    return orders;
                } catch (error) {
                    return [];
                }
            },
        },
    },
};

// -----------------------
// Methods replacement
// -----------------------
function buildURL(type: RSSType, searchParams: URLSearchParams, settings: typeof settings) {
    const url = new URL(getRSSPartByType(type, settings), settings.baseUrl);
    url.search = searchParams.toString();
    return url;
}

function getRSSPartByType(type: RSSType, settings: typeof settings) {
    switch (type) {
        case RSSType.Order:
            return settings.rss.order;
        case RSSType.Contract:
            return settings.rss.contract;
        default:
            throw new Error('Incorrect RSS type');
    }
}

function parseContent(content: string) {
    const parts = content.split('\n');
    const rootContentMap = new Map<string, any>();
    let currentContentMap = rootContentMap; 
    for (const part of parts) {
        const [key, value] = part.trim().split(':').map((v) => v.trim());
        if (!value) {
            currentContentMap = new Map<string, string>();
            rootContentMap.set(key, currentContentMap);
        } else {
            currentContentMap.set(key, value);
        }
    }
    return rootContentMap;
}

function parseContractStatus(status: string) {
    switch (status.toLowerCase()) {
        case 'исполнение':
            return ContractStatus.Execution;
        case 'исполнение завершено':
            return ContractStatus.ExecutionTerminated;
        case 'исполнение прекращено':
            return ContractStatus.ExecutionCompleted;
        case 'аннулировано':
            return ContractStatus.Invalidated;
        default:
            return ContractStatus.Unknown;
    }
}

// Добавил отдельную функцию для получения данных из RSS, чтобы не дублировать код в экшенах

async function fetchRSS(type: RSSType, searchParams: URLSearchParams) {
    const url = buildURL(type, searchParams, settings);
    const response = await fetch(url);
    const text = await response.text();
    const parser = new Parser();
    const result = await parser.parseString(text);
    return result.items;
}

export default ZakupkiRSSService;


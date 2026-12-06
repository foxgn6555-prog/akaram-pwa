import { buildImportTemplate } from './src/features/hr/lib/hrExcel'
const depts = ['الإدارة العامة','الشؤون القانونية','الشؤون المالية','العمليات الميدانية','الكراج المركزي','المحطة والمكبس','الموارد البشرية','تقنية المعلومات','غرفة العمليات','ورشة الصيانة']
const titles = [
 {name:'GPS',parent:'غرفة العمليات'},{name:'المالية',parent:'الشؤون المالية'},{name:'المدير التنفيذي',parent:'الإدارة العامة'},
 {name:'المدير المفوض',parent:'الإدارة العامة'},{name:'سائق',parent:'الكراج المركزي'},{name:'عامل',parent:'العمليات الميدانية'},
 {name:'عامل',parent:'المحطة والمكبس'},{name:'فني',parent:'ورشة الصيانة'},{name:'فني محطة',parent:'المحطة والمكبس'},
 {name:'متعهد',parent:'العمليات الميدانية'},{name:'متعهد',parent:'ورشة الصيانة'},{name:'محامي',parent:'الشؤون القانونية'},
 {name:'مدير الكراج',parent:'الكراج المركزي'},{name:'مدير المكبس والمحطة',parent:'المحطة والمكبس'},{name:'مدير الورشة',parent:'ورشة الصيانة'},
 {name:'مدير عمليات ميدانية',parent:'العمليات الميدانية'},{name:'مدير غرفة العمليات',parent:'غرفة العمليات'},{name:'مدير قاطع الزعفرانية',parent:'العمليات الميدانية'},
 {name:'مدير قاطع الكرادة',parent:'العمليات الميدانية'},{name:'مراقب محطة',parent:'المحطة والمكبس'},{name:'مراقبين الكراج',parent:'الكراج المركزي'},
 {name:'مسؤول قسم',parent:'العمليات الميدانية'},{name:'مشغل',parent:'المحطة والمكبس'},{name:'معاون المدير المفوض',parent:'الإدارة العامة'}]
async function main(){
  const wb = await buildImportTemplate({departments:depts, branches:['بغداد'], shifts:['صباحي','ليلي','مرن صباحي','مرن مسائي','مسائي'], jobTitles: titles})
  await wb.xlsx.writeFile('/tmp/template.xlsx')
  console.log('ok', wb.worksheets.map(w=>w.name))
}
void main()

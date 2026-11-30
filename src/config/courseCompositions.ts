/** 明确的业务规则；课号、学分、分类和专业均从当前培养方案读取。 */
export interface CourseCompositionDefinition {
  id: string
  aggregateNames: string[]
  componentBaseNames: string[]
  componentCount: number
}

export const courseCompositions: CourseCompositionDefinition[] = [{
  id: 'situation-policy',
  aggregateNames: ['形势与政策教育', '形势与政策'],
  componentBaseNames: ['形势与政策', '形势与政策教育'],
  componentCount: 8,
}]

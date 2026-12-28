import type { AcademicApi } from '../../../services/api/academic';
import type { Membership } from '../../../services/api/client';
import { academicInstitutionFor, bindAcademicApi } from '../academicClient';

describe('bindAcademicApi', () => {
  it('passes the token and the institution to the API and unwraps the result', async () => {
    const api = {
      sections: jest.fn(async () => ({ sections: [{ sectionId: 1 }] })),
      reviewTeacher: jest.fn(async () => ({ membershipId: 5, status: 'active' })),
    } as unknown as AcademicApi;
    const client = bindAcademicApi((call) => call('tok'), 7, api);
    await expect(client.sections(2, 3)).resolves.toEqual([{ sectionId: 1 }]);
    expect(api.sections).toHaveBeenCalledWith('tok', 7, 2, 3);
    await expect(client.reviewTeacher(5, 'approve')).resolves.toBeUndefined();
    expect(api.reviewTeacher).toHaveBeenCalledWith('tok', 7, 5, 'approve');
  });
});

describe('academicInstitutionFor', () => {
  const m = (institutionId: number, role: Membership['role'], status: Membership['status'] = 'active'): Membership => ({
    institutionId,
    institutionName: `I${institutionId}`,
    role,
    status,
    areaId: role === 'area_admin' ? 1 : null,
  });

  it('prefers the active institution, else the first one with the role', () => {
    const list = [m(1, 'area_admin'), m(2, 'area_admin'), m(3, 'institution_admin')];
    expect(academicInstitutionFor(list, 2, 'area_admin')).toBe(2);
    expect(academicInstitutionFor(list, 3, 'area_admin')).toBe(1);
    expect(academicInstitutionFor(list, null, 'institution_admin')).toBe(3);
    expect(academicInstitutionFor([m(4, 'area_admin', 'pending')], 4, 'area_admin')).toBeNull();
  });
});

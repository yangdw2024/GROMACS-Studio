pub fn build_simple_mdp(mdp_type: &str, dt: f64, nsteps: i64, temp: f64, press: f64) -> String {
    match mdp_type {
        "ions" => "; ions.mdp\nintegrator  = steep\nnsteps       = 1000\ncoulombtype  = PME\nrcoulomb     = 1.0\nrvdw         = 1.0\npbc          = xyz\n".to_string(),
        "em" => "; em.mdp\nintegrator  = steep\nemtol       = 1000.0\nemstep      = 0.01\nnsteps      = 50000\nnstlist     = 1\ncoulombtype = PME\nrcoulomb    = 1.0\nrvdw        = 1.0\npbc         = xyz\n".to_string(),
        "nvt" => {
            let steps = ((1000.0 / dt) * 1000.0) as i64;
            format!(
                "; nvt.mdp\ndefine      = -DPOSRES\nintegrator  = md\ndt          = {dt}\nnsteps      = {steps}\ncoulombtype = PME\nrcoulomb    = 1.0\nrvdw        = 1.0\npbc         = xyz\nconstraints = h-bonds\ntcoupl      = V-rescale\ntc-grps     = Protein Non-Protein\ntau_t       = 0.1 0.1\nref_t       = {temp} {temp}\nnstxout     = 5000\n"
            )
        }
        "npt" => {
            let steps = ((1000.0 / dt) * 1000.0) as i64;
            format!(
                "; npt.mdp\ndefine      = -DPOSRES\nintegrator  = md\ndt          = {dt}\nnsteps      = {steps}\ncoulombtype = PME\nrcoulomb    = 1.0\nrvdw        = 1.0\npbc         = xyz\nconstraints = h-bonds\ntcoupl      = V-rescale\ntc-grps     = Protein Non-Protein\ntau_t       = 0.1 0.1\nref_t       = {temp} {temp}\npcoupl      = Parrinello-Rahman\npcoupltype  = isotropic\ntau_p       = 2.0\nref_p       = {press}\ncompressibility = 4.5e-5\nnstxout     = 5000\n"
            )
        }
        _ => format!(
            "; md.mdp\nintegrator  = md\ndt          = {dt}\nnsteps      = {nsteps}\ncoulombtype = PME\nrcoulomb    = 1.0\nrvdw        = 1.0\npbc         = xyz\nconstraints = h-bonds\ntcoupl      = V-rescale\ntc-grps     = Protein Non-Protein\ntau_t       = 0.1 0.1\nref_t       = {temp} {temp}\npcoupl      = Parrinello-Rahman\npcoupltype  = isotropic\ntau_p       = 2.0\nref_p       = {press}\ncompressibility = 4.5e-5\nnstxout-compressed = 5000\n"
        ),
    }
}

pub fn build_annealing_mdp(prefix: &str, times: &[f64], temps: &[f64], mode: &str) -> String {
    let npoints = times.len();
    let total_time_ps = *times.last().unwrap_or(&1000.0);
    let nsteps = (total_time_ps / 0.002) as i64;
    let time_str = times.iter().map(|v| format!("{v}")).collect::<Vec<_>>().join(" ");
    let temp_str = temps.iter().map(|v| format!("{v}")).collect::<Vec<_>>().join(" ");
    let first_temp = temps.first().copied().unwrap_or(300.0);

    format!(
        "; 退火模拟 MDP 参数文件 ({prefix})\n\
integrator              = md\n\
dt                      = 0.002\n\
nsteps                  = {nsteps}\n\
nstxout-compressed      = 5000\n\
nstenergy               = 1000\n\
nstlog                  = 1000\n\
cutoff-scheme           = Verlet\n\
coulombtype             = PME\n\
rcoulomb                = 1.0\n\
rvdw                    = 1.0\n\
pbc                     = xyz\n\
constraints             = h-bonds\n\
tcoupl                  = V-rescale\n\
tc-grps                 = System\n\
tau_t                   = 0.1\n\
ref_t                   = {first_temp}\n\
annealing               = {mode}\n\
annealing-npoints       = {npoints}\n\
annealing-time          = {time_str}\n\
annealing-temp          = {temp_str}\n\
gen-vel                 = no\n\
continuation            = yes\n"
    )
}

pub fn build_plumed_metad(biasfactor: f64, height: f64, sigma: f64) -> String {
    format!(
        "# PLUMED Metadynamics Input\n\
d1: DISTANCE ATOMS=1,100\n\
METAD ...\n\
  LABEL=metad\n\
  ARG=d1\n\
  PACE=500\n\
  HEIGHT={height}\n\
  SIGMA={sigma}\n\
  BIASFACTOR={biasfactor}\n\
  TEMP=300\n\
  FILE=HILLS\n\
... METAD\n\
PRINT ARG=d1,metad.bias STRIDE=100 FILE=COLVAR\n"
    )
}

pub fn build_plumed_abf(min_val: f64, max_val: f64, nbins: i32) -> String {
    format!(
        "# PLUMED ABF Input\n\
d1: DISTANCE ATOMS=1,100\n\
ABF ...\n\
  ARG=d1\n\
  GRID_MIN={min_val}\n\
  GRID_MAX={max_val}\n\
  GRID_BIN={nbins}\n\
... ABF\n\
PRINT ARG=d1 STRIDE=100 FILE=COLVAR\n"
    )
}
